import { Router } from 'express';
import { z } from 'zod';
import { gpsEventSchema } from '@routesphere/api-contracts';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { CircuitBreaker } from '../../shared/circuitBreaker';
import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '../../shared/errors';
import { resilientFetchJson } from '../../shared/httpClient';
import { enqueueEtaRecalculation } from '../../workers/queues';

export const trackingRouter = Router();
trackingRouter.use(requireAuth);

const trackingBreaker = new CircuitBreaker('tracking-service', 3, 30000);

trackingRouter.post(
  '/events',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'),
  validateRequest({ body: gpsEventSchema }),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof gpsEventSchema>;

      if (req.user!.role === 'DRIVER') {
        const activeOrder = await prisma.dispatchOrder.findFirst({
          where: {
            driverId: req.user!.driverId ?? '00000000-0000-0000-0000-000000000000',
            vehicleId: body.vehicleId,
            status: { in: ['ASSIGNED', 'ACTIVE'] },
          },
        });
        if (!activeOrder) {
          throw new ForbiddenError('Drivers can only submit GPS events for their actively assigned vehicle');
        }
      }

      const vehicle = await prisma.vehicle.findFirst({ where: { id: body.vehicleId, deletedAt: null } });
      if (!vehicle) throw new NotFoundError('Vehicle not found');

      try {
        const result = await resilientFetchJson<Record<string, unknown>>(
          `${env.TRACKING_SERVICE_URL}/internal/v1/tracking/ingest`,
          trackingBreaker,
          {
            method: 'POST',
            body: {
              event_id: body.eventId,
              vehicle_id: body.vehicleId,
              driver_id: body.driverId ?? req.user!.driverId ?? null,
              lat: body.lat,
              lng: body.lng,
              recorded_at: body.recordedAt,
              received_at: body.receivedAt,
              speed_kmh: body.speedKmh,
              heading: body.heading,
              accuracy_m: body.accuracyM,
              source: body.source,
            },
            timeoutMs: env.SERVICE_REQUEST_TIMEOUT_MS,
            retries: 1,
            requestId: req.requestId,
          }
        );

        if (result.accepted !== false && result.projection_updated) {
          void enqueueEtaRecalculation(body.vehicleId);
        }

        res.status(result.accepted === false ? 422 : 201).json(result);
      } catch (err) {
        await prisma.backgroundJobFailure
          .create({
            data: {
              queueName: 'tracking-ingest',
              jobId: body.eventId,
              jobName: 'forward-gps-event',
              payload: body,
              errorMessage: err instanceof Error ? err.message : 'Tracking service unavailable',
            },
          })
          .catch(() => {});

        throw new ServiceUnavailableError('Tracking service is temporarily unavailable', {
          eventId: body.eventId,
        });
      }
    } catch (err) {
      next(err);
    }
  }
);

trackingRouter.get(
  '/vehicles/:id/latest',
  requireRole('FLEET_ADMIN', 'DISPATCHER', 'DRIVER'),
  async (req, res, next) => {
    try {
      if (req.user!.role === 'DRIVER') {
        const assigned = await prisma.dispatchOrder.findFirst({
          where: {
            driverId: req.user!.driverId ?? '00000000-0000-0000-0000-000000000000',
            vehicleId: String(req.params.id),
            status: { in: ['ASSIGNED', 'ACTIVE'] },
          },
        });
        if (!assigned) throw new ForbiddenError('Drivers can only view latest location of their assigned vehicle');
      }

      const latest = await prisma.vehicleLatestLocation.findUnique({ where: { vehicleId: String(req.params.id) } });
      if (!latest) throw new NotFoundError('No latest location recorded for vehicle');
      res.json(latest);
    } catch (err) {
      next(err);
    }
  }
);

trackingRouter.get(
  '/vehicles/:id/history',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  async (req, res, next) => {
    try {
      const limit = Math.min(Number(req.query.limit ?? 100), 500);
      const events = await prisma.gpsEvent.findMany({
        where: { vehicleId: String(req.params.id) },
        orderBy: { recordedAt: 'desc' },
        take: limit,
      });
      res.json({ vehicleId: String(req.params.id), count: events.length, events });
    } catch (err) {
      next(err);
    }
  }
);

trackingRouter.get('/shipments/:id', async (req, res, next) => {
  try {
    const shipment = await prisma.shipment.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      include: {
        assignments: {
          where: { isActive: true },
          include: { vehicle: { include: { latestLocation: true } } },
        },
        trackingEvents: { orderBy: { occurredAt: 'desc' }, take: 50 },
        etaPredictions: { orderBy: { calculatedAt: 'desc' }, take: 1 },
      },
    });
    if (!shipment) throw new NotFoundError('Shipment not found');
    if (req.user!.role === 'CUSTOMER' && shipment.customerId !== req.user!.id) {
      throw new ForbiddenError('Customers can only track their own shipments');
    }
    if (req.user!.role === 'DRIVER') {
      const assigned = shipment.assignments.some((a) => a.driverId === req.user!.driverId);
      if (!assigned) throw new ForbiddenError('Drivers can only track assigned shipments');
    }

    res.json({
      shipmentId: shipment.id,
      trackingNumber: shipment.trackingNumber,
      status: shipment.status,
      latestVehicleLocation: shipment.assignments[0]?.vehicle?.latestLocation ?? null,
      latestEta: shipment.etaPredictions[0] ?? null,
      events: shipment.trackingEvents,
    });
  } catch (err) {
    next(err);
  }
});

trackingRouter.post(
  '/simulator/run',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  async (req, res, next) => {
    try {
      const result = await resilientFetchJson<Record<string, unknown>>(
        `${env.TRACKING_SERVICE_URL}/internal/v1/simulator/run`,
        trackingBreaker,
        {
          method: 'POST',
          body: req.body,
          timeoutMs: env.SERVICE_REQUEST_TIMEOUT_MS,
          requestId: req.requestId,
        }
      );
      res.json(result);
    } catch (err) {
      next(
        new ServiceUnavailableError('GPS simulator unavailable because tracking-service is unreachable', {
          reason: err instanceof Error ? err.message : 'Unknown error',
        })
      );
    }
  }
);
