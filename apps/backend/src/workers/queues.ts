import { Queue } from 'bullmq';
import { env } from '../config/env';
import { isRedisHealthy } from '../config/redis';

const connectionConfig = {
  url: env.REDIS_URL,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
};

let queuesInitialized = false;
let delayDetectionQueue: Queue | null = null;
let etaRecalcQueue: Queue | null = null;
let notificationQueue: Queue | null = null;

export function getQueues() {
  if (env.NODE_ENV === 'test' && !process.env.ENABLE_TEST_REDIS) {
    return { delayDetectionQueue: null, etaRecalcQueue: null, notificationQueue: null };
  }
  if (!queuesInitialized) {
    delayDetectionQueue = new Queue('delayed-shipment-detection', { connection: connectionConfig });
    etaRecalcQueue = new Queue('eta-recalculation', { connection: connectionConfig });
    notificationQueue = new Queue('notification-delivery', { connection: connectionConfig });
    queuesInitialized = true;
  }
  return { delayDetectionQueue, etaRecalcQueue, notificationQueue };
}

export async function enqueueEtaRecalculation(vehicleId: string): Promise<boolean> {
  if (!(await isRedisHealthy())) return false;
  const { etaRecalcQueue: q } = getQueues();
  if (!q) return false;
  await q.add('recalc-eta', { vehicleId }, { jobId: `eta-${vehicleId}-${Math.floor(Date.now() / 10000)}`, attempts: 3, backoff: { type: 'exponential', delay: 1000 } }).catch(() => {});
  return true;
}

export async function enqueueNotificationDelivery(payload: {
  recipient: string;
  channel: 'EMAIL' | 'SMS';
  subject: string;
  body: string;
}): Promise<boolean> {
  if (!(await isRedisHealthy())) return false;
  const { notificationQueue: q } = getQueues();
  if (!q) return false;
  await q.add('send-notification', payload, { attempts: 3, backoff: { type: 'exponential', delay: 1000 } }).catch(() => {});
  return true;
}

export async function closeQueues(): Promise<void> {
  await Promise.all([
    delayDetectionQueue?.close(),
    etaRecalcQueue?.close(),
    notificationQueue?.close(),
  ]);
  queuesInitialized = false;
}
