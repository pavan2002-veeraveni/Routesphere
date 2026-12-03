import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '@routesphere/api-contracts';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { NotFoundError } from '../../shared/errors';
import { buildPaginationMeta } from '../../utils/helpers';

export const maintenanceRouter = Router();
maintenanceRouter.use(requireAuth, requireRole('FLEET_ADMIN', 'DISPATCHER'));

const createMaintSchema = z.object({
  vehicleId: z.string().uuid(),
  maintenanceType: z.string().min(2).max(80),
  description: z.string().min(2).max(500),
  scheduledDate: z.string().datetime(),
  odometerAtService: z.number().min(0).optional(),
  costUsd: z.number().min(0).optional(),
  vendorName: z.string().max(120).optional(),
});

const updateMaintSchema = z.object({
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  completedDate: z.string().datetime().optional(),
  costUsd: z.number().min(0).optional(),
  description: z.string().max(500).optional(),
});

maintenanceRouter.get('/', validateRequest({ query: paginationQuerySchema }), async (req, res, next) => {
  try {
    const { page, limit } = req.query as unknown as { page: number; limit: number };
    const [items, total] = await Promise.all([
      prisma.vehicleMaintenance.findMany({
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { scheduledDate: 'desc' },
        include: { vehicle: { select: { id: true, plateNumber: true, make: true, model: true, status: true } } },
      }),
      prisma.vehicleMaintenance.count(),
    ]);
    res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
  } catch (err) {
    next(err);
  }
});

maintenanceRouter.post(
  '/',
  requireRole('FLEET_ADMIN'),
  validateRequest({ body: createMaintSchema }),
  async (req, res, next) => {
    try {
      const record = await prisma.$transaction(async (tx) => {
        const created = await tx.vehicleMaintenance.create({
          data: {
            ...req.body,
            scheduledDate: new Date(req.body.scheduledDate),
          },
        });
        await tx.vehicle.update({
          where: { id: req.body.vehicleId },
          data: { status: 'MAINTENANCE' },
        });
        return created;
      });
      res.status(201).json(record);
    } catch (err) {
      next(err);
    }
  }
);

maintenanceRouter.patch(
  '/:id',
  requireRole('FLEET_ADMIN'),
  validateRequest({ body: updateMaintSchema }),
  async (req, res, next) => {
    try {
      const existing = await prisma.vehicleMaintenance.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) throw new NotFoundError('Maintenance record not found');

      const updated = await prisma.$transaction(async (tx) => {
        const rec = await tx.vehicleMaintenance.update({
          where: { id: existing.id },
          data: {
            ...req.body,
            ...(req.body.completedDate ? { completedDate: new Date(req.body.completedDate) } : {}),
          },
        });
        if (req.body.status === 'COMPLETED' || req.body.status === 'CANCELLED') {
          await tx.vehicle.update({
            where: { id: existing.vehicleId },
            data: { status: 'AVAILABLE' },
          });
        }
        return rec;
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);
