import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z
    .string()
    .default('postgresql://routesphere:routesphere_dev_password_change_me@localhost:5432/routesphere?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev_access_secret_minimum_32_chars_change_in_prod'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_refresh_secret_minimum_32_chars_change_in_prod'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
  TRACKING_SERVICE_URL: z.string().default('http://localhost:8001'),
  ROUTE_OPTIMIZER_URL: z.string().default('http://localhost:8002'),
  SERVICE_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  MAPS_PROVIDER_MODE: z.enum(['mock', 'sandbox', 'live']).default('mock'),
  MAPS_API_URL: z.string().default('https://nominatim.openstreetmap.org/search'),
  NOTIFICATIONS_PROVIDER_MODE: z.enum(['mock', 'sandbox', 'live']).default('mock'),
  NOTIFICATIONS_WEBHOOK_URL: z.string().default(''),
  SHIPPING_LABELS_PROVIDER_MODE: z.enum(['mock', 'sandbox', 'live']).default('mock'),
  SHIPPING_LABELS_API_URL: z.string().default(''),
  WEBHOOK_SIGNING_SECRET: z.string().default('dev_webhook_signing_secret_change_me'),
  EXPOSE_SANDBOX_RESET_TOKEN: z.enum(['true', 'false']).default('false'),
});

export const env = envSchema.parse(process.env);
