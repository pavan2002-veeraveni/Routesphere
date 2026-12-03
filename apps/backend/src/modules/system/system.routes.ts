import { Router } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { isRedisHealthy } from '../../config/redis';

export const systemRouter = Router();

systemRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'routesphere-backend',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  });
});

systemRouter.get('/ready', async (_req, res) => {
  let databaseOk = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseOk = true;
  } catch {
    databaseOk = false;
  }

  const redisOk = await isRedisHealthy();

  const checkService = async (url: string) => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 1500);
      const r = await fetch(`${url}/health`, { signal: ctrl.signal });
      clearTimeout(t);
      return r.ok;
    } catch {
      return false;
    }
  };

  const [trackingOk, optimizerOk] = await Promise.all([
    checkService(env.TRACKING_SERVICE_URL),
    checkService(env.ROUTE_OPTIMIZER_URL),
  ]);

  const statusCode = databaseOk ? 200 : 503;
  res.status(statusCode).json({
    status: databaseOk ? 'ready' : 'degraded',
    dependencies: {
      postgresql: databaseOk ? 'up' : 'down',
      redis: redisOk ? 'up' : 'down',
      trackingService: trackingOk ? 'up' : 'down',
      routeOptimizer: optimizerOk ? 'up' : 'down',
    },
  });
});
