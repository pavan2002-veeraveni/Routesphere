import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '@routesphere/api-contracts';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { NotFoundError } from '../../shared/errors';
import { buildPaginationMeta } from '../../utils/helpers';

export const warehousesRouter = Router();
warehousesRouter.use(requireAuth);

const createWarehouseSchema = z.object({
  code: z.string().min(2).max(24),
  name: z.string().min(2).max(120),
  address: z.string().min(3),
  city: z.string().min(1),
  state: z.string().min(1),
  country: z.string().default('US'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  capacityUnits: z.number().int().positive().default(1000),
});

const createOperationSchema = z.object({
  shipmentId: z.string().uuid().optional(),
  operationType: z.enum(['INBOUND', 'OUTBOUND', 'LOADING', 'UNLOADING']),
  dockDoor: z.string().max(30).optional(),
  referenceCode: z.string().max(60).optional(),
  notes: z.string().max(500).optional(),
});

warehousesRouter.get('/', validateRequest({ query: paginationQuerySchema }), async (req, res, next) => {
  try {
    const { page, limit, search } = req.query as unknown as { page: number; limit: number; search?: string };
    const where = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: 'insensitive' as const } },
              { name: { contains: search, mode: 'insensitive' as const } },
              { city: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      prisma.warehouse.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          zones: true,
          _count: { select: { inventory: true, operations: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.warehouse.count({ where }),
    ]);
    res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
  } catch (err) {
    next(err);
  }
});

warehousesRouter.post(
  '/',
  requireRole('FLEET_ADMIN', 'WAREHOUSE_OPERATOR'),
  validateRequest({ body: createWarehouseSchema }),
  async (req, res, next) => {
    try {
      const created = await prisma.warehouse.create({ data: req.body });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

warehousesRouter.get('/:id', async (req, res, next) => {
  try {
    const warehouse = await prisma.warehouse.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      include: {
        zones: true,
        inventory: { orderBy: { updatedAt: 'desc' } },
        operations: {
          orderBy: { occurredAt: 'desc' },
          take: 25,
          include: {
            operator: { select: { firstName: true, lastName: true } },
            shipment: { select: { id: true, trackingNumber: true, status: true } },
          },
        },
      },
    });
    if (!warehouse) throw new NotFoundError('Warehouse not found');
    res.json(warehouse);
  } catch (err) {
    next(err);
  }
});

warehousesRouter.patch(
  '/:id',
  requireRole('FLEET_ADMIN', 'WAREHOUSE_OPERATOR'),
  validateRequest({ body: createWarehouseSchema.partial() }),
  async (req, res, next) => {
    try {
      const existing = await prisma.warehouse.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
      if (!existing) throw new NotFoundError('Warehouse not found');
      const updated = await prisma.warehouse.update({ where: { id: existing.id }, data: req.body });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

warehousesRouter.post(
  '/:id/operations',
  requireRole('FLEET_ADMIN', 'WAREHOUSE_OPERATOR'),
  validateRequest({ body: createOperationSchema }),
  async (req, res, next) => {
    try {
      const warehouse = await prisma.warehouse.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
      if (!warehouse) throw new NotFoundError('Warehouse not found');
      const op = await prisma.warehouseOperation.create({
        data: {
          warehouseId: warehouse.id,
          operatorId: req.user!.id,
          ...req.body,
        },
      });
      res.status(201).json(op);
    } catch (err) {
      next(err);
    }
  }
);
