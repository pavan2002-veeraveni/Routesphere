import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '@routesphere/api-contracts';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta } from '../../utils/helpers';
import { recordAuditLog } from '../audit/audit.service';

export const driversRouter = Router();
driversRouter.use(requireAuth);

const createDriverSchema = z.object({
  userId: z.string().uuid(),
  licenseNumber: z.string().min(4).max(40),
  licenseClass: z.string().min(2).max(20).optional(),
  licenseExpiry: z.string().datetime(),
  phone: z.string().min(5).max(30),
});

const updateDriverSchema = z.object({
  licenseNumber: z.string().min(4).max(40).optional(),
  licenseClass: z.string().min(2).max(20).optional(),
  licenseExpiry: z.string().datetime().optional(),
  phone: z.string().min(5).max(30).optional(),
  status: z.enum(['AVAILABLE', 'ON_DUTY', 'OFF_DUTY', 'SUSPENDED']).optional(),
});

driversRouter.get(
  '/',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  validateRequest({ query: paginationQuerySchema }),
  async (req, res, next) => {
    try {
      const { page, limit, search } = req.query as unknown as { page: number; limit: number; search?: string };
      const where = {
        deletedAt: null,
        ...(search
          ? {
              OR: [
                { licenseNumber: { contains: search, mode: 'insensitive' as const } },
                { user: { firstName: { contains: search, mode: 'insensitive' as const } } },
                { user: { lastName: { contains: search, mode: 'insensitive' as const } } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        prisma.driver.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
            dispatchOrders: { where: { status: { in: ['ASSIGNED', 'ACTIVE'] } }, take: 5 },
          },
        }),
        prisma.driver.count({ where }),
      ]);
      res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
    } catch (err) {
      next(err);
    }
  }
);

driversRouter.post(
  '/',
  requireRole('FLEET_ADMIN'),
  validateRequest({ body: createDriverSchema }),
  async (req, res, next) => {
    try {
      const driver = await prisma.driver.create({
        data: {
          ...req.body,
          licenseExpiry: new Date(req.body.licenseExpiry),
        },
        include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      });
      await recordAuditLog({
        actorId: req.user!.id,
        action: 'DRIVER_CREATED',
        entityType: 'Driver',
        entityId: driver.id,
        afterState: { licenseNumber: driver.licenseNumber },
        requestId: req.requestId,
      });
      res.status(201).json(driver);
    } catch (err) {
      next(err);
    }
  }
);

driversRouter.get('/:id', requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'), async (req, res, next) => {
  try {
    if (req.user!.role === 'DRIVER' && req.user!.driverId !== req.params.id) {
      throw new ForbiddenError('Drivers can only view their own profile');
    }
    const driver = await prisma.driver.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true } },
        documents: true,
        availabilityWindows: true,
        dispatchOrders: { orderBy: { createdAt: 'desc' }, take: 15, include: { shipment: true, vehicle: true } },
      },
    });
    if (!driver) throw new NotFoundError('Driver not found');
    res.json(driver);
  } catch (err) {
    next(err);
  }
});

driversRouter.patch(
  '/:id',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  validateRequest({ body: updateDriverSchema }),
  async (req, res, next) => {
    try {
      const existing = await prisma.driver.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
      if (!existing) throw new NotFoundError('Driver not found');
      const updated = await prisma.driver.update({
        where: { id: existing.id },
        data: {
          ...req.body,
          ...(req.body.licenseExpiry ? { licenseExpiry: new Date(req.body.licenseExpiry) } : {}),
        },
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

driversRouter.get('/:id/assignments', requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'), async (req, res, next) => {
  try {
    if (req.user!.role === 'DRIVER' && req.user!.driverId !== req.params.id) {
      throw new ForbiddenError('Drivers can only view their own assignments');
    }
    const assignments = await prisma.dispatchOrder.findMany({
      where: { driverId: String(req.params.id) },
      orderBy: { scheduledStartAt: 'desc' },
      include: {
        shipment: { include: { stops: { orderBy: { stopOrder: 'asc' } } } },
        vehicle: true,
        route: { include: { stops: { orderBy: { sequenceOrder: 'asc' } } } },
      },
    });
    res.json({ data: assignments });
  } catch (err) {
    next(err);
  }
});
