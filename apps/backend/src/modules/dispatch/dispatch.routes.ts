import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '@routesphere/api-contracts';
import { requireAuth, requireRole } from '../../middleware/auth';
import { idempotencyMiddleware } from '../../middleware/idempotency';
import { validateRequest } from '../../middleware/validate';
import { dispatchService } from './dispatch.service';

export const dispatchRouter = Router();
dispatchRouter.use(requireAuth, requireRole('FLEET_ADMIN', 'DISPATCHER'));

const createDispatchSchema = z.object({
  shipmentId: z.string().uuid(),
  scheduledStartAt: z.string().datetime(),
  scheduledEndAt: z.string().datetime(),
  routeId: z.string().uuid().optional(),
  notes: z.string().max(500).optional(),
});

const assignDispatchSchema = z.object({
  driverId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  routeId: z.string().uuid().optional(),
});

dispatchRouter.get(
  '/',
  validateRequest({
    query: paginationQuerySchema.extend({
      status: z.enum(['PENDING', 'ASSIGNED', 'ACTIVE', 'COMPLETED', 'CANCELLED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await dispatchService.list(req.query as never);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

dispatchRouter.post('/', validateRequest({ body: createDispatchSchema }), async (req, res, next) => {
  try {
    const order = await dispatchService.create(req.user!.id, req.body, req.requestId);
    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
});

dispatchRouter.post(
  '/:id/assign',
  idempotencyMiddleware,
  validateRequest({ body: assignDispatchSchema }),
  async (req, res, next) => {
    try {
      const assigned = await dispatchService.assign(String(req.params.id), req.user!.id, req.body, req.requestId);
      res.json(assigned);
    } catch (err) {
      next(err);
    }
  }
);

dispatchRouter.post('/:id/cancel', async (req, res, next) => {
  try {
    const cancelled = await dispatchService.cancel(
      String(req.params.id),
      req.user!.id,
      (req.body as { reason?: string } | undefined)?.reason,
      req.requestId
    );
    res.json(cancelled);
  } catch (err) {
    next(err);
  }
});
