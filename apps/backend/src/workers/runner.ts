import { Job, Worker } from 'bullmq';
import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { integrationsService } from '../modules/integrations/integrations.service';
import { CircuitBreaker } from '../shared/circuitBreaker';
import { resilientFetchJson } from '../shared/httpClient';
import { haversineKm } from '../utils/helpers';

const workerEtaBreaker = new CircuitBreaker('worker-eta-tracking', 3, 30000);

export async function detectDelayedShipments(): Promise<{ flaggedCount: number }> {
  const now = new Date();
  const overdue = await prisma.shipment.findMany({
    where: {
      deletedAt: null,
      status: { in: ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] },
      scheduledDeliveryAt: { lt: now },
    },
    take: 50,
  });

  let flaggedCount = 0;
  for (const s of overdue) {
    const delayMinutes = Math.max(1, Math.round((now.getTime() - s.scheduledDeliveryAt.getTime()) / 60000));
    await prisma.etaPrediction.create({
      data: {
        shipmentId: s.id,
        predictedEta: new Date(now.getTime() + 15 * 60000),
        remainingDistanceKm: 10,
        estimatedSpeedKmh: 50,
        delayMinutes,
        isDelayed: true,
        modelVersion: 'delay-detector-v1',
        assumptionsJson: { detectedByWorker: true },
      },
    });
    await prisma.notification.create({
      data: {
        userId: s.customerId,
        title: `Delay Alert: ${s.trackingNumber}`,
        message: `Shipment ${s.trackingNumber} is currently ${delayMinutes} minutes past its scheduled delivery window.`,
      },
    });
    flaggedCount += 1;
  }

  return { flaggedCount };
}

export async function processEtaRecalcJob(payload: { vehicleId: string }): Promise<{ updatedShipments: number }> {
  const activeOrders = await prisma.dispatchOrder.findMany({
    where: { vehicleId: payload.vehicleId, status: { in: ['ASSIGNED', 'ACTIVE'] } },
    include: {
      shipment: {
        include: {
          stops: { where: { status: { in: ['PENDING', 'ARRIVED'] } }, orderBy: { stopOrder: 'asc' } },
        },
      },
      vehicle: { include: { latestLocation: true } },
    },
  });

  let updatedShipments = 0;
  for (const order of activeOrders) {
    const loc = order.vehicle?.latestLocation;
    const curLat = loc?.lat ?? order.shipment.originLat;
    const curLng = loc?.lng ?? order.shipment.originLng;
    const stops =
      order.shipment.stops.length > 0
        ? order.shipment.stops.map((s) => ({ lat: s.lat, lng: s.lng, service_minutes: s.serviceMinutes }))
        : [{ lat: order.shipment.destinationLat, lng: order.shipment.destinationLng, service_minutes: 10 }];

    let etaIso: string;
    let remKm: number;
    let speedKmh: number;
    let delayMinutes: number;
    let isDelayed: boolean;
    let modelVersion: string;

    try {
      const resp = await resilientFetchJson<{
        predicted_eta: string;
        remaining_distance_km: number;
        estimated_speed_kmh: number;
        delay_minutes: number;
        is_delayed: boolean;
        model_version: string;
      }>(`${env.TRACKING_SERVICE_URL}/internal/v1/eta/calculate`, workerEtaBreaker, {
        method: 'POST',
        body: {
          shipment_id: order.shipmentId,
          vehicle_id: payload.vehicleId,
          current_lat: curLat,
          current_lng: curLng,
          current_speed_kmh: loc?.speedKmh ?? 60,
          remaining_stops: stops,
          scheduled_delivery_at: order.shipment.scheduledDeliveryAt.toISOString(),
        },
        timeoutMs: env.SERVICE_REQUEST_TIMEOUT_MS,
      });
      etaIso = resp.predicted_eta;
      remKm = resp.remaining_distance_km;
      speedKmh = resp.estimated_speed_kmh;
      delayMinutes = resp.delay_minutes;
      isDelayed = resp.is_delayed;
      modelVersion = resp.model_version;
    } catch {
      remKm = Math.round(haversineKm(curLat, curLng, order.shipment.destinationLat, order.shipment.destinationLng) * 1.22 * 100) / 100;
      speedKmh = 60;
      const eta = new Date(Date.now() + Math.round((remKm / speedKmh) * 60) * 60000);
      etaIso = eta.toISOString();
      delayMinutes = Math.max(0, Math.round((eta.getTime() - order.shipment.scheduledDeliveryAt.getTime()) / 60000));
      isDelayed = delayMinutes > 0;
      modelVersion = 'worker-fallback-v1';
    }

    await prisma.etaPrediction.create({
      data: {
        shipmentId: order.shipmentId,
        vehicleId: payload.vehicleId,
        predictedEta: new Date(etaIso),
        remainingDistanceKm: remKm,
        estimatedSpeedKmh: speedKmh,
        delayMinutes,
        isDelayed,
        modelVersion,
      },
    });
    updatedShipments += 1;
  }
  return { updatedShipments };
}

export async function recordJobFailure(queueName: string, job: Job | undefined, err: Error) {
  await prisma.backgroundJobFailure
    .create({
      data: {
        queueName,
        jobId: String(job?.id ?? 'unknown'),
        jobName: job?.name ?? 'unknown',
        payload: (job?.data ?? {}) as Prisma.InputJsonValue,
        errorMessage: err.message,
        stackTrace: err.stack?.slice(0, 2000),
        attemptsMade: job?.attemptsMade ?? 1,
      },
    })
    .catch(() => {});
}

export function startWorkers() {
  const connection = { url: env.REDIS_URL, maxRetriesPerRequest: null };

  const delayWorker = new Worker(
    'delayed-shipment-detection',
    async () => detectDelayedShipments(),
    { connection }
  );
  delayWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, 'Delay detection job failed');
    void recordJobFailure('delayed-shipment-detection', job, err);
  });

  const etaWorker = new Worker(
    'eta-recalculation',
    async (job) => processEtaRecalcJob(job.data as { vehicleId: string }),
    { connection }
  );
  etaWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, 'ETA recalculation job failed');
    void recordJobFailure('eta-recalculation', job, err);
  });

  const notifyWorker = new Worker(
    'notification-delivery',
    async (job) => {
      const data = job.data as { recipient: string; channel: 'EMAIL' | 'SMS'; subject: string; body: string };
      return integrationsService.sendExternalNotification(data);
    },
    { connection }
  );
  notifyWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, 'Notification job failed');
    void recordJobFailure('notification-delivery', job, err);
  });

  logger.info('RouteSphere BullMQ workers started (delay, eta, notification)');

  const shutdown = async () => {
    await Promise.all([delayWorker.close(), etaWorker.close(), notifyWorker.close()]);
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  startWorkers();
}
