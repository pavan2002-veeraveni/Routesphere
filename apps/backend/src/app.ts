import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { openApiSpec } from './config/swagger';
import { correlationIdMiddleware } from './middleware/correlationId';
import { errorHandler } from './middleware/errorHandler';
import { apiRateLimiter } from './middleware/rateLimit';
import { analyticsRouter } from './modules/analytics/analytics.routes';
import { authRouter } from './modules/auth/auth.routes';
import { deliveriesRouter } from './modules/deliveries/deliveries.routes';
import { dispatchRouter } from './modules/dispatch/dispatch.routes';
import { driversRouter } from './modules/drivers/drivers.routes';
import { etaRouter } from './modules/eta/eta.routes';
import { fleetRouter } from './modules/fleet/fleet.routes';
import { integrationsRouter } from './modules/integrations/integrations.routes';
import { maintenanceRouter } from './modules/maintenance/maintenance.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { routesRouter } from './modules/routes/routes.routes';
import { shipmentsRouter } from './modules/shipments/shipments.routes';
import { systemRouter } from './modules/system/system.routes';
import { trackingRouter } from './modules/tracking/tracking.routes';
import { usersRouter } from './modules/users/users.routes';
import { warehousesRouter } from './modules/warehouses/warehouses.routes';
import { NotFoundError } from './shared/errors';

export function createApp() {
  const app = express();

  const allowedOrigins = new Set(
    [
      ...env.CORS_ORIGIN.split(',').map((s) => s.trim()),
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
      process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : '',
      process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '',
    ].filter(Boolean)
  );

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(correlationIdMiddleware);
  app.use('/api/v1', apiRateLimiter);

  // OpenAPI / Swagger UI
  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Versioned API Routes
  app.use('/api/v1', systemRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/shipments', shipmentsRouter);
  app.use('/api/v1/vehicles', fleetRouter);
  app.use('/api/v1/drivers', driversRouter);
  app.use('/api/v1/warehouses', warehousesRouter);
  app.use('/api/v1/routes', routesRouter);
  app.use('/api/v1/dispatch', dispatchRouter);
  app.use('/api/v1/tracking', trackingRouter);
  app.use('/api/v1', etaRouter);
  app.use('/api/v1/deliveries', deliveriesRouter);
  app.use('/api/v1/maintenance', maintenanceRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/analytics', analyticsRouter);
  app.use('/api/v1/integrations', integrationsRouter);

  app.use((_req, _res, next) => {
    next(new NotFoundError('API endpoint not found'));
  });

  app.use(errorHandler);
  return app;
}

const app = createApp();
export default app;
