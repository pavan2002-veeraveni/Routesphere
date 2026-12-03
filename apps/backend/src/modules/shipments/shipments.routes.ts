import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema, shipmentPriorityEnum, shipmentStatusEnum } from '@routesphere/api-contracts';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { shipmentsService } from './shipments.service';

export const shipmentsRouter = Router();
shipmentsRouter.use(requireAuth);

const listQuerySchema = paginationQuerySchema.extend({
  status: shipmentStatusEnum.optional(),
  priority: shipmentPriorityEnum.optional(),
});

const createShipmentSchema = z.object({
  customerId: z.string().uuid().optional(),
  originWarehouseId: z.string().uuid().optional(),
  priority: shipmentPriorityEnum.optional(),
  originAddress: z.string().min(3),
  originLat: z.number().min(-90).max(90),
  originLng: z.number().min(-180).max(180),
  destinationAddress: z.string().min(3),
  destinationLat: z.number().min(-90).max(90),
  destinationLng: z.number().min(-180).max(180),
  scheduledPickupAt: z.string().datetime(),
  scheduledDeliveryAt: z.string().datetime(),
  notes: z.string().max(1000).optional(),
  items: z
    .array(
      z.object({
        sku: z.string().min(1),
        description: z.string().min(1),
        quantity: z.number().int().positive(),
        weightKg: z.number().positive(),
        volumeM3: z.number().positive(),
        hazmat: z.boolean().optional(),
      })
    )
    .optional(),
  stops: z
    .array(
      z.object({
        stopOrder: z.number().int().positive(),
        stopType: z.enum(['PICKUP', 'WAYPOINT', 'DELIVERY']),
        address: z.string().min(3),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        windowStart: z.string().datetime().optional(),
        windowEnd: z.string().datetime().optional(),
        serviceMinutes: z.number().int().min(0).max(240).optional(),
      })
    )
    .optional(),
});

const updateShipmentSchema = z.object({
  status: shipmentStatusEnum.optional(),
  priority: shipmentPriorityEnum.optional(),
  notes: z.string().max(1000).optional(),
  reason: z.string().max(500).optional(),
});

shipmentsRouter.get('/', validateRequest({ query: listQuerySchema }), async (req, res, next) => {
  try {
    const result = await shipmentsService.list(req.user!, req.query as never);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.post(
  '/',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'CUSTOMER'),
  validateRequest({ body: createShipmentSchema }),
  async (req, res, next) => {
    try {
      const created = await shipmentsService.create(req.user!, req.body, req.requestId);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

shipmentsRouter.get('/:id', async (req, res, next) => {
  try {
    const shipment = await shipmentsService.getById(String(req.params.id), req.user!);
    res.json(shipment);
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.patch(
  '/:id',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR', 'DRIVER'),
  validateRequest({ body: updateShipmentSchema }),
  async (req, res, next) => {
    try {
      const updated = await shipmentsService.updateStatusOrDetails(
        String(String(req.params.id)),
        req.user!,
        req.body,
        req.requestId
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

shipmentsRouter.delete(
  '/:id',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'CUSTOMER'),
  async (req, res, next) => {
    try {
      const cancelled = await shipmentsService.cancel(
        String(req.params.id),
        req.user!,
        (req.body as { reason?: string } | undefined)?.reason,
        req.requestId
      );
      res.json(cancelled);
    } catch (err) {
      next(err);
    }
  }
);

shipmentsRouter.get('/:id/history', async (req, res, next) => {
  try {
    const history = await shipmentsService.getHistory(String(req.params.id), req.user!);
    res.json({ data: history });
  } catch (err) {
    next(err);
  }
});

shipmentsRouter.get('/:id/tracking', async (req, res, next) => {
  try {
    const tracking = await shipmentsService.getTracking(String(req.params.id), req.user!);
    res.json(tracking);
  } catch (err) {
    next(err);
  }
});
