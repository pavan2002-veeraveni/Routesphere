import { Queue } from 'bullmq';
import { env } from '../config/env';

const connectionConfig = {
  url: env.REDIS_URL,
  maxRetriesPerRequest: null,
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

export async function closeQueues(): Promise<void> {
  await Promise.all([
    delayDetectionQueue?.close(),
    etaRecalcQueue?.close(),
    notificationQueue?.close(),
  ]);
  queuesInitialized = false;
}
