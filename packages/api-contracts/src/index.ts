import { z } from 'zod';

export const roleEnum = z.enum([
  'FLEET_ADMIN',
  'DISPATCHER',
  'DRIVER',
  'WAREHOUSE_OPERATOR',
  'CUSTOMER',
]);

export const shipmentStatusEnum = z.enum([
  'CREATED',
  'CONFIRMED',
  'READY_FOR_DISPATCH',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'FAILED_DELIVERY',
  'RETURNED',
]);

export const shipmentPriorityEnum = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

export const gpsEventSchema = z.object({
  eventId: z.string().min(4).max(128),
  vehicleId: z.string().uuid(),
  driverId: z.string().uuid().nullable().optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  recordedAt: z.string().datetime(),
  receivedAt: z.string().datetime().optional(),
  speedKmh: z.number().min(0).max(300).optional(),
  heading: z.number().min(0).max(360).optional(),
  accuracyM: z.number().min(0).max(5000).optional(),
  source: z.string().min(2).max(64).default('gps-device'),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});
