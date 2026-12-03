import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { ShipmentStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { recordAuditLog } from '../audit/audit.service';
import { assertValidShipmentTransition } from '../shipments/shipment.stateMachine';
import { enqueueNotificationDelivery } from '../../workers/queues';

export const deliveriesRouter = Router();
deliveriesRouter.use(requireAuth);

const deliveryStatusSchema = z.object({
  status: z.enum(['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_DELIVERY']),
  notes: z.string().max(500).optional(),
  failureReason: z.string().max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

const proofSchema = z.object({
  recipientName: z.string().min(1).max(120),
  deliveryNotes: z.string().max(1000).optional(),
  failureReason: z.string().max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  signature: z
    .object({
      signerName: z.string().min(1).max(120),
      signatureData: z.string().min(4).max(200000),
    })
    .optional(),
  attachments: z
    .array(
      z.object({
        fileName: z.string().min(1).max(180),
        mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']),
        fileSizeBytes: z.number().int().positive().max(10 * 1024 * 1024),
        storageUrl: z.string().min(1).max(500),
      })
    )
    .max(5)
    .optional(),
});

deliveriesRouter.post(
  '/:id/status',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'),
  validateRequest({ body: deliveryStatusSchema }),
  async (req, res, next) => {
    try {
      const shipment = await prisma.shipment.findFirst({
        where: { id: String(req.params.id), deletedAt: null },
        include: { assignments: { where: { isActive: true } } },
      });
      if (!shipment) throw new NotFoundError('Shipment not found');

      if (req.user!.role === 'DRIVER') {
        const assigned = shipment.assignments.some((a) => a.driverId === req.user!.driverId);
        if (!assigned) throw new ForbiddenError('Drivers can only update assigned deliveries');
      }

      const targetStatus = req.body.status as ShipmentStatus;
      assertValidShipmentTransition(shipment.status, targetStatus);

      const updated = await prisma.$transaction(async (tx) => {
        const s = await tx.shipment.update({
          where: { id: shipment.id },
          data: {
            status: targetStatus,
            ...(targetStatus === 'DELIVERED' ? { actualDeliveredAt: new Date() } : {}),
          },
        });
        await tx.shipmentStatusHistory.create({
          data: {
            shipmentId: shipment.id,
            fromStatus: shipment.status,
            toStatus: targetStatus,
            actorId: req.user!.id,
            reason: req.body.failureReason ?? req.body.notes,
          },
        });
        await tx.shipmentTrackingEvent.create({
          data: {
            shipmentId: shipment.id,
            eventType: `DELIVERY_${targetStatus}`,
            description: req.body.failureReason ?? req.body.notes ?? `Delivery status updated to ${targetStatus}`,
            lat: req.body.lat,
            lng: req.body.lng,
          },
        });
        if (targetStatus === 'DELIVERED') {
          await tx.dispatchOrder.updateMany({
            where: { shipmentId: shipment.id, status: { in: ['ASSIGNED', 'ACTIVE'] } },
            data: { status: 'COMPLETED', actualEndAt: new Date() },
          });
          for (const a of shipment.assignments) {
            await tx.driver.update({ where: { id: a.driverId }, data: { status: 'AVAILABLE' } });
            await tx.vehicle.update({ where: { id: a.vehicleId }, data: { status: 'AVAILABLE' } });
          }
          await tx.shipmentAssignment.updateMany({
            where: { shipmentId: shipment.id, isActive: true },
            data: { isActive: false, unassignedAt: new Date() },
          });
        }
        return s;
      });

      await recordAuditLog({
        actorId: req.user!.id,
        action: 'DELIVERY_STATUS_UPDATED',
        entityType: 'Shipment',
        entityId: shipment.id,
        beforeState: { status: shipment.status },
        afterState: { status: updated.status },
        requestId: req.requestId,
      });

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

deliveriesRouter.post(
  '/:id/proof',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'),
  validateRequest({ body: proofSchema }),
  async (req, res, next) => {
    try {
      const shipment = await prisma.shipment.findFirst({
        where: { id: String(req.params.id), deletedAt: null },
        include: {
          customer: { select: { email: true } },
          assignments: {
            orderBy: { assignedAt: 'desc' },
          },
          dispatchOrders: {
            where: { status: { in: ['ASSIGNED', 'ACTIVE', 'COMPLETED'] } },
            orderBy: { updatedAt: 'desc' },
          },
        },
      });
      if (!shipment) throw new NotFoundError('Shipment not found');

      let driverId = req.user!.driverId;
      if (req.user!.role === 'DRIVER') {
        const assignedViaHistory =
          shipment.assignments.some((a) => a.driverId === driverId) ||
          shipment.dispatchOrders.some((d) => d.driverId === driverId);
        if (!assignedViaHistory) throw new ForbiddenError('Drivers can only upload POD for assigned deliveries');
      } else if (!driverId) {
        driverId = shipment.assignments[0]?.driverId ?? shipment.dispatchOrders[0]?.driverId;
        if (!driverId) {
          const fallbackDriver = await prisma.driver.findFirst();
          if (!fallbackDriver) throw new NotFoundError('No driver record available for POD attribution');
          driverId = fallbackDriver.id;
        }
      }

      const proof = await prisma.$transaction(async (tx) => {
        const created = await tx.deliveryProof.create({
          data: {
            shipmentId: shipment.id,
            driverId: driverId!,
            recipientName: req.body.recipientName,
            deliveryNotes: req.body.deliveryNotes,
            failureReason: req.body.failureReason,
            lat: req.body.lat,
            lng: req.body.lng,
            signature: req.body.signature ? { create: req.body.signature } : undefined,
            attachments: req.body.attachments?.length ? { create: req.body.attachments } : undefined,
          },
          include: { signature: true, attachments: true },
        });

        await tx.notification.create({
          data: {
            userId: shipment.customerId,
            title: `Proof of Delivery Recorded (${shipment.trackingNumber})`,
            message: `Received by ${req.body.recipientName}.`,
          },
        });

        return created;
      });

      if (shipment.customer?.email) {
        void enqueueNotificationDelivery({
          recipient: shipment.customer.email,
          channel: 'EMAIL',
          subject: `Proof of Delivery Recorded (${shipment.trackingNumber})`,
          body: `Your shipment ${shipment.trackingNumber} was received by ${req.body.recipientName}.`,
        });
      }

      res.status(201).json(proof);
    } catch (err) {
      next(err);
    }
  }
);

const ALLOWED_UPLOAD_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

const UPLOAD_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'routesphere-uploads', 'pod')
  : path.resolve(process.cwd(), 'uploads', 'pod');

deliveriesRouter.post(
  '/:id/proof/upload',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'),
  validateRequest({
    body: z.object({
      fileName: z.string().min(1).max(120),
      mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']),
      contentBase64: z.string().min(8).max(7_000_000),
    }),
  }),
  async (req, res, next) => {
    try {
      const shipment = await prisma.shipment.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
      if (!shipment) throw new NotFoundError('Shipment not found');
      const ext = ALLOWED_UPLOAD_MIME[req.body.mimeType];
      const base64Body = req.body.contentBase64.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(base64Body, 'base64');
      if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
        throw new ForbiddenError('Uploaded POD attachment exceeds 5MB limit or is empty');
      }
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      const safeName = `${shipment.id}-${crypto.randomUUID().slice(0, 8)}${ext}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, safeName), buffer);
      res.status(201).json({
        fileName: req.body.fileName,
        mimeType: req.body.mimeType,
        fileSizeBytes: buffer.length,
        storageUrl: `/api/v1/deliveries/attachments/${safeName}`,
      });
    } catch (err) {
      next(err);
    }
  }
);

deliveriesRouter.get('/attachments/:fileName', requireAuth, (req, res, next) => {
  try {
    const safeBase = path.basename(String(req.params.fileName));
    const target = path.join(UPLOAD_DIR, safeBase);
    if (!fs.existsSync(target)) throw new NotFoundError('Attachment not found');
    res.sendFile(target);
  } catch (err) {
    next(err);
  }
});

deliveriesRouter.get('/:id/proof', async (req, res, next) => {
  try {
    const shipment = await prisma.shipment.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
    if (!shipment) throw new NotFoundError('Shipment not found');
    if (req.user!.role === 'CUSTOMER' && shipment.customerId !== req.user!.id) {
      throw new ForbiddenError('Customers can only view POD for their own shipments');
    }

    const proofs = await prisma.deliveryProof.findMany({
      where: { shipmentId: shipment.id },
      include: { signature: true, attachments: true, driver: { include: { user: { select: { firstName: true, lastName: true } } } } },
      orderBy: { deliveredAt: 'desc' },
    });
    res.json({ data: proofs });
  } catch (err) {
    next(err);
  }
});
