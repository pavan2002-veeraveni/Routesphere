import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ServiceUnavailableError, UnauthorizedError } from '../../shared/errors';
import { integrationsService } from './integrations.service';

export const integrationsRouter = Router();

integrationsRouter.get('/status', requireAuth, requireRole('FLEET_ADMIN', 'DISPATCHER'), (_req, res) => {
  res.json(integrationsService.getStatus());
});

integrationsRouter.get('/logs', requireAuth, requireRole('FLEET_ADMIN'), async (_req, res, next) => {
  try {
    const logs = await prisma.integrationLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ data: logs });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.post(
  '/geocode',
  requireAuth,
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  validateRequest({
    body: z.object({ address: z.string().min(3), simulateOutage: z.boolean().optional() }),
  }),
  async (req, res, next) => {
    try {
      const result = await integrationsService.geocodeAddress(
        req.body.address,
        req.requestId,
        Boolean(req.body.simulateOutage)
      );
      res.json(result);
    } catch (err) {
      next(new ServiceUnavailableError(err instanceof Error ? err.message : 'Geocoding provider unavailable'));
    }
  }
);

integrationsRouter.post(
  '/labels',
  requireAuth,
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR'),
  validateRequest({
    body: z.object({
      trackingNumber: z.string().min(3),
      originAddress: z.string().min(3),
      destinationAddress: z.string().min(3),
      weightKg: z.number().positive(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await integrationsService.generateShippingLabel(req.body, req.requestId);
      res.status(201).json(result);
    } catch (err) {
      next(new ServiceUnavailableError(err instanceof Error ? err.message : 'Label provider unavailable'));
    }
  }
);

integrationsRouter.post('/webhooks/carrier', (req, res, next) => {
  try {
    const signature = req.header('x-routesphere-signature');
    const raw = req.rawBody ?? JSON.stringify(req.body ?? {});
    if (!integrationsService.verifyWebhookSignature(raw, signature)) {
      throw new UnauthorizedError('Invalid webhook signature');
    }
    res.status(202).json({ received: true, verified: true });
  } catch (err) {
    next(err);
  }
});
