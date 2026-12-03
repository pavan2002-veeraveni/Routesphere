import express from 'express';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/prisma';
import { closeRedis } from './config/redis';
import { closeQueues } from './workers/queues';

const app: express.Express = createApp();

if (!process.env.VERCEL) {
  const server = app.listen(env.BACKEND_PORT, () => {
    logger.info({ port: env.BACKEND_PORT }, 'RouteSphere Core API listening');
  });

  async function gracefulShutdown(signal: string) {
    logger.info({ signal }, 'Shutdown signal received; closing resources');
    server.close(async () => {
      await closeQueues();
      await closeRedis();
      await prisma.$disconnect();
      logger.info('Graceful shutdown complete');
      process.exit(0);
    });
  }

  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
}

export default app;
if (typeof module !== 'undefined') {
  module.exports = Object.assign(app, { default: app });
}
