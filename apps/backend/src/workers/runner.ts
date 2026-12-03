import { Job, Worker } from 'bullmq';
import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { integrationsService } from '../modules/integrations/integrations.service';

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

async function recordJobFailure(queueName: string, job: Job | undefined, err: Error) {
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

  logger.info('RouteSphere BullMQ workers started');

  const shutdown = async () => {
    await Promise.all([delayWorker.close(), notifyWorker.close()]);
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  startWorkers();
}
