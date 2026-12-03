import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { CircuitBreaker } from '../../shared/circuitBreaker';
import { ForbiddenError, NotFoundError } from '../../shared/errors';
import { resilientFetchJson } from '../../shared/httpClient';
import { haversineKm } from '../../utils/helpers';

export const etaRouter = Router();
etaRouter.use(requireAuth);

const etaBreaker = new CircuitBreaker('eta-tracking-service', 3, 30000);

etaRouter.get('/shipments/:id/eta', async (req, res, next) => {
  try {
    const shipment = await prisma.shipment.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      include: {
        assignments: { where: { isActive: true } },
        etaPredictions: { orderBy: { calculatedAt: 'desc' }, take: 5 },
      },
    });
    if (!shipment) throw new NotFoundError('Shipment not found');
    if (req.user!.role === 'CUSTOMER' && shipment.customerId !== req.user!.id) {
      throw new ForbiddenError('Customers can only view ETA for their own shipments');
    }
    res.json({
      shipmentId: shipment.id,
      trackingNumber: shipment.trackingNumber,
      latestEta: shipment.etaPredictions[0] ?? null,
      history: shipment.etaPredictions,
    });
  } catch (err) {
    next(err);
  }
});

etaRouter.post(
  '/eta/recalculate',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  validateRequest({
    body: z.object({
      shipmentId: z.string().uuid(),
      delayFactor: z.number().min(0.5).max(3.0).default(1.0),
    }),
  }),
  async (req, res, next) => {
    try {
      const shipment = await prisma.shipment.findFirst({
        where: { id: req.body.shipmentId, deletedAt: null },
        include: {
          stops: { where: { status: { in: ['PENDING', 'ARRIVED'] } }, orderBy: { stopOrder: 'asc' } },
          assignments: {
            where: { isActive: true },
            include: { vehicle: { include: { latestLocation: true } } },
          },
        },
      });
      if (!shipment) throw new NotFoundError('Shipment not found');

      const latestLoc = shipment.assignments[0]?.vehicle?.latestLocation;
      const curLat = latestLoc?.lat ?? shipment.originLat;
      const curLng = latestLoc?.lng ?? shipment.originLng;
      const remainingStops =
        shipment.stops.length > 0
          ? shipment.stops.map((s) => ({ lat: s.lat, lng: s.lng, service_minutes: s.serviceMinutes }))
          : [{ lat: shipment.destinationLat, lng: shipment.destinationLng, service_minutes: 10 }];

      let predictionData: {
        predicted_eta: string;
        remaining_distance_km: number;
        estimated_speed_kmh: number;
        delay_minutes: number;
        is_delayed: boolean;
        model_version: string;
        assumptions: Record<string, unknown>;
      };

      try {
        predictionData = await resilientFetchJson(
          `${env.TRACKING_SERVICE_URL}/internal/v1/eta/calculate`,
          etaBreaker,
          {
            method: 'POST',
            body: {
              shipment_id: shipment.id,
              vehicle_id: shipment.assignments[0]?.vehicleId ?? null,
              current_lat: curLat,
              current_lng: curLng,
              current_speed_kmh: latestLoc?.speedKmh ?? 65,
              remaining_stops: remainingStops,
              scheduled_delivery_at: shipment.scheduledDeliveryAt.toISOString(),
              delay_factor: req.body.delayFactor,
            },
            timeoutMs: env.SERVICE_REQUEST_TIMEOUT_MS,
            requestId: req.requestId,
          }
        );
      } catch {
        // Explicit fallback estimation when tracking-service is unreachable
        const distKm = Math.round(haversineKm(curLat, curLng, shipment.destinationLat, shipment.destinationLng) * 1.22 * 100) / 100;
        const speedKmh = 60;
        const travelMin = Math.round((distKm / speedKmh) * 60 * req.body.delayFactor);
        const eta = new Date(Date.now() + travelMin * 60000);
        const delayMinutes = Math.max(0, Math.round((eta.getTime() - shipment.scheduledDeliveryAt.getTime()) / 60000));
        predictionData = {
          predicted_eta: eta.toISOString(),
          remaining_distance_km: distKm,
          estimated_speed_kmh: speedKmh,
          delay_minutes: delayMinutes,
          is_delayed: delayMinutes > 0,
          model_version: 'express-fallback-v1',
          assumptions: { fallback: true, reason: 'tracking-service unavailable' },
        };
      }

      const saved = await prisma.etaPrediction.create({
        data: {
          shipmentId: shipment.id,
          vehicleId: shipment.assignments[0]?.vehicleId ?? null,
          predictedEta: new Date(predictionData.predicted_eta),
          remainingDistanceKm: predictionData.remaining_distance_km,
          estimatedSpeedKmh: predictionData.estimated_speed_kmh,
          delayMinutes: predictionData.delay_minutes,
          isDelayed: predictionData.is_delayed,
          modelVersion: predictionData.model_version,
          assumptionsJson: predictionData.assumptions as object,
        },
      });

      res.json(saved);
    } catch (err) {
      next(err);
    }
  }
);
