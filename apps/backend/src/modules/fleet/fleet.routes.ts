import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '@routesphere/api-contracts';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ConflictError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta } from '../../utils/helpers';
import { recordAuditLog } from '../audit/audit.service';

export const fleetRouter = Router();
fleetRouter.use(requireAuth);

const createVehicleSchema = z.object({
  vin: z.string().min(8).max(32),
  plateNumber: z.string().min(3).max(24),
  make: z.string().min(1).max(60),
  model: z.string().min(1).max(60),
  year: z.number().int().min(1990).max(2035),
  vehicleType: z.string().min(2).max(40),
  maxWeightKg: z.number().positive(),
  maxVolumeM3: z.number().positive(),
  currentOdometerKm: z.number().min(0).optional(),
  homeWarehouseId: z.string().uuid().optional(),
});

const updateVehicleSchema = createVehicleSchema.partial().extend({
  status: z.enum(['AVAILABLE', 'IN_USE', 'MAINTENANCE', 'RETIRED']).optional(),
});

fleetRouter.get(
  '/',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR'),
  validateRequest({ query: paginationQuerySchema }),
  async (req, res, next) => {
    try {
      const { page, limit, search } = req.query as unknown as { page: number; limit: number; search?: string };
      const where = {
        deletedAt: null,
        ...(search
          ? {
              OR: [
                { plateNumber: { contains: search, mode: 'insensitive' as const } },
                { make: { contains: search, mode: 'insensitive' as const } },
                { model: { contains: search, mode: 'insensitive' as const } },
                { vin: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        prisma.vehicle.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: { latestLocation: true, homeWarehouse: { select: { id: true, name: true, code: true } } },
        }),
        prisma.vehicle.count({ where }),
      ]);
      res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
    } catch (err) {
      next(err);
    }
  }
);

fleetRouter.post(
  '/',
  requireRole('FLEET_ADMIN'),
  validateRequest({ body: createVehicleSchema }),
  async (req, res, next) => {
    try {
      const created = await prisma.vehicle.create({ data: req.body });
      await recordAuditLog({
        actorId: req.user!.id,
        action: 'VEHICLE_CREATED',
        entityType: 'Vehicle',
        entityId: created.id,
        afterState: { plateNumber: created.plateNumber, vin: created.vin },
        requestId: req.requestId,
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

fleetRouter.get('/:id', requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'), async (req, res, next) => {
  try {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      include: {
        latestLocation: true,
        documents: true,
        availabilityWindows: { orderBy: { startAt: 'asc' } },
        maintenanceRecords: { orderBy: { scheduledDate: 'desc' }, take: 10 },
        dispatchOrders: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });
    if (!vehicle) throw new NotFoundError('Vehicle not found');
    res.json(vehicle);
  } catch (err) {
    next(err);
  }
});

fleetRouter.patch(
  '/:id',
  requireRole('FLEET_ADMIN'),
  validateRequest({ body: updateVehicleSchema }),
  async (req, res, next) => {
    try {
      const existing = await prisma.vehicle.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
      if (!existing) throw new NotFoundError('Vehicle not found');
      const updated = await prisma.vehicle.update({ where: { id: existing.id }, data: req.body });
      await recordAuditLog({
        actorId: req.user!.id,
        action: 'VEHICLE_UPDATED',
        entityType: 'Vehicle',
        entityId: updated.id,
        beforeState: { status: existing.status },
        afterState: { status: updated.status },
        requestId: req.requestId,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

fleetRouter.delete('/:id', requireRole('FLEET_ADMIN'), async (req, res, next) => {
  try {
    const existing = await prisma.vehicle.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
    if (!existing) throw new NotFoundError('Vehicle not found');
    const activeDispatch = await prisma.dispatchOrder.findFirst({
      where: { vehicleId: existing.id, status: { in: ['ASSIGNED', 'ACTIVE'] } },
    });
    if (activeDispatch) {
      throw new ConflictError('Cannot retire vehicle while assigned to an active dispatch order');
    }
    await prisma.vehicle.update({
      where: { id: existing.id },
      data: { deletedAt: new Date(), status: 'RETIRED' },
    });
    res.json({ message: 'Vehicle retired', id: existing.id });
  } catch (err) {
    next(err);
  }
});

fleetRouter.get('/:id/maintenance', requireRole('FLEET_ADMIN', 'DISPATCHER'), async (req, res, next) => {
  try {
    const records = await prisma.vehicleMaintenance.findMany({
      where: { vehicleId: String(req.params.id) },
      orderBy: { scheduledDate: 'desc' },
    });
    res.json({ data: records });
  } catch (err) {
    next(err);
  }
});
