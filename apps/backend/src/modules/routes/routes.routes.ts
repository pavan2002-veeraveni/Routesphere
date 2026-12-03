import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '@routesphere/api-contracts';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { CircuitBreaker } from '../../shared/circuitBreaker';
import { NotFoundError, ServiceUnavailableError } from '../../shared/errors';
import { resilientFetchJson } from '../../shared/httpClient';
import { buildPaginationMeta } from '../../utils/helpers';

export const routesRouter = Router();
routesRouter.use(requireAuth);

const optimizerBreaker = new CircuitBreaker('route-optimizer', 3, 30000);

const createRouteSchema = z.object({
  name: z.string().min(2).max(120),
  vehicleId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  stops: z
    .array(
      z.object({
        shipmentStopId: z.string().uuid().optional(),
        sequenceOrder: z.number().int().positive(),
        address: z.string().min(3),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      })
    )
    .min(1),
});

const optimizeRouteSchema = z.object({
  vehicleId: z.string().uuid(),
  driverId: z.string().uuid().optional(),
  maxDistanceKm: z.number().positive().default(500),
  averageSpeedKmh: z.number().min(10).max(130).default(60),
  origin: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    address: z.string().optional(),
  }),
  stops: z
    .array(
      z.object({
        stopId: z.string().min(1),
        shipmentId: z.string().min(1),
        stopType: z.enum(['PICKUP', 'WAYPOINT', 'DELIVERY']).default('DELIVERY'),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        address: z.string().optional(),
        weightKg: z.number().min(0).default(0),
        volumeM3: z.number().min(0).default(0),
        windowStart: z.string().datetime().optional(),
        windowEnd: z.string().datetime().optional(),
        serviceMinutes: z.number().int().min(0).max(240).default(10),
        pairedPickupStopId: z.string().optional(),
      })
    )
    .min(1),
});

routesRouter.get('/', validateRequest({ query: paginationQuerySchema }), async (req, res, next) => {
  try {
    const { page, limit } = req.query as unknown as { page: number; limit: number };
    const [items, total] = await Promise.all([
      prisma.route.findMany({
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          vehicle: { select: { id: true, plateNumber: true, make: true, model: true } },
          driver: { include: { user: { select: { firstName: true, lastName: true } } } },
          stops: { orderBy: { sequenceOrder: 'asc' } },
        },
      }),
      prisma.route.count(),
    ]);
    res.json({ data: items, meta: buildPaginationMeta(page, limit, total) });
  } catch (err) {
    next(err);
  }
});

routesRouter.post(
  '/',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  validateRequest({ body: createRouteSchema }),
  async (req, res, next) => {
    try {
      const route = await prisma.route.create({
        data: {
          name: req.body.name,
          vehicleId: req.body.vehicleId,
          driverId: req.body.driverId,
          stops: { create: req.body.stops },
        },
        include: { stops: { orderBy: { sequenceOrder: 'asc' } } },
      });
      res.status(201).json(route);
    } catch (err) {
      next(err);
    }
  }
);

routesRouter.get('/:id', async (req, res, next) => {
  try {
    const route = await prisma.route.findUnique({
      where: { id: String(req.params.id) },
      include: {
        vehicle: true,
        driver: { include: { user: { select: { firstName: true, lastName: true } } } },
        stops: { orderBy: { sequenceOrder: 'asc' } },
        optimizationRuns: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    if (!route) throw new NotFoundError('Route not found');
    res.json(route);
  } catch (err) {
    next(err);
  }
});

routesRouter.post(
  '/optimize',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  validateRequest({ body: optimizeRouteSchema }),
  async (req, res, next) => {
    try {
      const vehicle = await prisma.vehicle.findFirst({ where: { id: req.body.vehicleId, deletedAt: null } });
      if (!vehicle) throw new NotFoundError('Vehicle not found');

      const driver = req.body.driverId
        ? await prisma.driver.findFirst({ where: { id: req.body.driverId, deletedAt: null } })
        : null;

      const optimizerPayload = {
        vehicle_id: vehicle.id,
        driver_id: driver?.id ?? null,
        vehicle_available: vehicle.status !== 'MAINTENANCE' && vehicle.status !== 'RETIRED',
        driver_available: driver ? driver.status !== 'OFF_DUTY' && driver.status !== 'SUSPENDED' : true,
        vehicle_capacity_kg: vehicle.maxWeightKg,
        vehicle_capacity_m3: vehicle.maxVolumeM3,
        max_distance_km: req.body.maxDistanceKm,
        average_speed_kmh: req.body.averageSpeedKmh,
        origin: req.body.origin,
        stops: req.body.stops.map((s: (typeof req.body.stops)[number]) => ({
          stop_id: s.stopId,
          shipment_id: s.shipmentId,
          stop_type: s.stopType,
          lat: s.lat,
          lng: s.lng,
          address: s.address,
          weight_kg: s.weightKg,
          volume_m3: s.volumeM3,
          window_start: s.windowStart,
          window_end: s.windowEnd,
          service_minutes: s.serviceMinutes,
          paired_pickup_stop_id: s.pairedPickupStopId,
        })),
      };

      let result: Record<string, unknown>;
      try {
        result = await resilientFetchJson<Record<string, unknown>>(
          `${env.ROUTE_OPTIMIZER_URL}/internal/v1/routes/optimize`,
          optimizerBreaker,
          {
            method: 'POST',
            body: optimizerPayload,
            timeoutMs: env.SERVICE_REQUEST_TIMEOUT_MS,
            retries: 1,
            requestId: req.requestId,
          }
        );
      } catch (err) {
        throw new ServiceUnavailableError('Route optimization service is temporarily unavailable', {
          reason: err instanceof Error ? err.message : 'Unknown error',
        });
      }

      await prisma.routeOptimizationRun.create({
        data: {
          algorithm: String((result.algorithm_metadata as Record<string, unknown> | undefined)?.algorithm ?? 'vrp-solver'),
          inputPayload: optimizerPayload,
          outputPayload: result as object,
          feasible: Boolean(result.feasible),
          violationsJson: (result.constraint_violations ?? []) as object,
          computeTimeMs: Number(
            (result.algorithm_metadata as Record<string, unknown> | undefined)?.compute_time_ms ?? 0
          ),
        },
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

routesRouter.post(
  '/:id/recalculate',
  requireRole('FLEET_ADMIN', 'DISPATCHER'),
  async (req, res, next) => {
    try {
      const route = await prisma.route.findUnique({
        where: { id: String(req.params.id) },
        include: {
          stops: {
            orderBy: { sequenceOrder: 'asc' },
            include: { shipmentStop: { include: { shipment: true } } },
          },
          vehicle: true,
        },
      });
      if (!route) throw new NotFoundError('Route not found');
      if (!route.vehicle || route.stops.length === 0) {
        res.json({ message: 'Route has no vehicle or stops to recalculate', route });
        return;
      }

      const origin = { lat: route.stops[0].lat, lng: route.stops[0].lng, address: route.stops[0].address };
      const payload = {
        vehicle_id: route.vehicle.id,
        driver_id: route.driverId,
        vehicle_available: route.vehicle.status !== 'MAINTENANCE',
        driver_available: true,
        vehicle_capacity_kg: route.vehicle.maxWeightKg,
        vehicle_capacity_m3: route.vehicle.maxVolumeM3,
        max_distance_km: 800,
        origin,
        stops: route.stops.map((s) => ({
          stop_id: s.id,
          shipment_id: s.shipmentStop?.shipmentId ?? route.id,
          stop_type: s.shipmentStop?.stopType ?? 'DELIVERY',
          lat: s.lat,
          lng: s.lng,
          address: s.address,
          weight_kg: s.shipmentStop?.shipment?.totalWeightKg ?? 0,
          volume_m3: s.shipmentStop?.shipment?.totalVolumeM3 ?? 0,
          service_minutes: s.shipmentStop?.serviceMinutes ?? 10,
        })),
      };

      const result = await resilientFetchJson<{
        total_distance_km: number;
        estimated_duration_minutes: number;
        feasible: boolean;
        optimized_stops: Array<{ stop_id: string; sequence_order: number; distance_from_prev_km: number }>;
      }>(`${env.ROUTE_OPTIMIZER_URL}/internal/v1/routes/optimize`, optimizerBreaker, {
        method: 'POST',
        body: payload,
        timeoutMs: env.SERVICE_REQUEST_TIMEOUT_MS,
        requestId: req.requestId,
      });

      const updated = await prisma.route.update({
        where: { id: route.id },
        data: {
          totalDistanceKm: result.total_distance_km,
          estimatedDurationMin: result.estimated_duration_minutes,
        },
      });

      res.json({ route: updated, optimization: result });
    } catch (err) {
      next(err);
    }
  }
);
