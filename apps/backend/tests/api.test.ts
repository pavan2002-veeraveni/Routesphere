import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';

// Mock Prisma client for isolated API & RBAC & failure scenario verification without live PG dependency
const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  $disconnect: vi.fn(),
  user: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
  role: { findUnique: vi.fn() },
  userSession: { create: vi.fn(), updateMany: vi.fn() },
  refreshToken: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  shipment: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), groupBy: vi.fn() },
  shipmentStatusHistory: { create: vi.fn(), findMany: vi.fn() },
  shipmentTrackingEvent: { create: vi.fn() },
  shipmentAssignment: { create: vi.fn(), updateMany: vi.fn() },
  vehicle: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), groupBy: vi.fn() },
  driver: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
  warehouse: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
  dispatchOrder: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  route: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
  routeOptimizationRun: { create: vi.fn() },
  gpsEvent: { findMany: vi.fn() },
  vehicleLatestLocation: { findUnique: vi.fn() },
  etaPrediction: { create: vi.fn(), count: vi.fn() },
  deliveryProof: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  vehicleMaintenance: { findMany: vi.fn(), aggregate: vi.fn() },
  notification: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
  auditLog: { create: vi.fn() },
  integrationLog: { create: vi.fn(), findMany: vi.fn() },
  idempotencyKey: { findUnique: vi.fn(), create: vi.fn() },
  backgroundJobFailure: { create: vi.fn() },
}));

vi.mock('../src/config/prisma', () => ({ prisma: mockPrisma }));

import { createApp } from '../src/app';

const app = createApp();

function makeToken(role: string, id = '11111111-1111-4111-8111-111111111111', driverId: string | null = null) {
  return jwt.sign(
    { sub: id, email: `${role.toLowerCase()}@routesphere.local`, role, driverId, sessionId: 'sess-1' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '15m' }
  );
}

describe('RouteSphere Express API Integration & Failure Scenarios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.auditLog.create.mockResolvedValue({});
    mockPrisma.integrationLog.create.mockResolvedValue({});
  });

  it('GET /api/v1/health returns 200 OK with X-Request-ID', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('GET /api/v1/ready reports 503 when PostgreSQL connection is interrupted (Failure Scenario #11)', async () => {
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(503);
    expect(res.body.dependencies.postgresql).toBe('down');
  });

  it('rejects expired or invalid authentication token with 401 (Failure Scenario #12)', async () => {
    const expired = jwt.sign({ sub: 'u1', email: 'a@b.com', role: 'DISPATCHER' }, env.JWT_ACCESS_SECRET, {
      expiresIn: '-10s',
    });
    const res = await request(app).get('/api/v1/shipments').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('enforces RBAC & resource ownership: CUSTOMER cannot view another customer shipment', async () => {
    const customerToken = makeToken('CUSTOMER', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    mockPrisma.shipment.findFirst.mockResolvedValueOnce({
      id: '99999999-9999-4999-8999-999999999999',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignments: [],
    });

    const res = await request(app)
      .get('/api/v1/shipments/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('enforces RBAC: CUSTOMER cannot access /api/v1/users or /api/v1/dispatch', async () => {
    const customerToken = makeToken('CUSTOMER');
    const r1 = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${customerToken}`);
    const r2 = await request(app).get('/api/v1/dispatch').set('Authorization', `Bearer ${customerToken}`);
    expect(r1.status).toBe(403);
    expect(r2.status).toBe(403);
  });

  it('prevents concurrent/conflicting driver assignment inside transaction (Failure Scenario #4)', async () => {
    const dispatcherToken = makeToken('DISPATCHER');
    const dispatchId = '11111111-1111-4111-8111-111111111111';
    const driverId = '22222222-2222-4222-8222-222222222222';
    const vehicleId = '33333333-3333-4333-8333-333333333333';

    mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => unknown) => {
      const tx = {
        ...mockPrisma,
        $queryRaw: vi.fn().mockResolvedValue([]),
        dispatchOrder: {
          ...mockPrisma.dispatchOrder,
          findUnique: vi.fn().mockResolvedValue({
            id: dispatchId,
            dispatchNumber: 'DSP-100',
            shipmentId: '44444444-4444-4444-8444-444444444444',
            status: 'PENDING',
            scheduledStartAt: new Date('2026-12-03T10:00:00Z'),
            scheduledEndAt: new Date('2026-12-03T14:00:00Z'),
            shipment: { totalWeightKg: 200, totalVolumeM3: 2, status: 'READY_FOR_DISPATCH' },
          }),
          findFirst: vi.fn().mockResolvedValueOnce({ id: 'conflict-1', dispatchNumber: 'DSP-099' }),
        },
        driver: { ...mockPrisma.driver, findFirst: vi.fn().mockResolvedValue({ id: driverId, status: 'AVAILABLE' }) },
        vehicle: {
          ...mockPrisma.vehicle,
          findFirst: vi.fn().mockResolvedValue({ id: vehicleId, status: 'AVAILABLE', maxWeightKg: 1000, maxVolumeM3: 10 }),
        },
      };
      return cb(tx as never);
    });

    const res = await request(app)
      .post(`/api/v1/dispatch/${dispatchId}/assign`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({ driverId, vehicleId });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('overlapping dispatch');
  });

  it('rejects vehicle capacity exceeded during dispatch assignment (Failure Scenario #5)', async () => {
    const dispatcherToken = makeToken('DISPATCHER');
    const dispatchId = '11111111-1111-4111-8111-111111111111';
    const driverId = '22222222-2222-4222-8222-222222222222';
    const vehicleId = '33333333-3333-4333-8333-333333333333';

    mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => unknown) => {
      const tx = {
        ...mockPrisma,
        $queryRaw: vi.fn().mockResolvedValue([]),
        dispatchOrder: {
          ...mockPrisma.dispatchOrder,
          findUnique: vi.fn().mockResolvedValue({
            id: dispatchId,
            dispatchNumber: 'DSP-101',
            shipmentId: '44444444-4444-4444-8444-444444444444',
            status: 'PENDING',
            scheduledStartAt: new Date(),
            scheduledEndAt: new Date(Date.now() + 3600000),
            shipment: { totalWeightKg: 5000, totalVolumeM3: 2, status: 'READY_FOR_DISPATCH' },
          }),
        },
        driver: { ...mockPrisma.driver, findFirst: vi.fn().mockResolvedValue({ id: driverId, status: 'AVAILABLE' }) },
        vehicle: {
          ...mockPrisma.vehicle,
          findFirst: vi.fn().mockResolvedValue({ id: vehicleId, status: 'AVAILABLE', maxWeightKg: 1000, maxVolumeM3: 10 }),
        },
      };
      return cb(tx as never);
    });

    const res = await request(app)
      .post(`/api/v1/dispatch/${dispatchId}/assign`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({ driverId, vehicleId });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('exceeds vehicle capacity');
  });

  it('returns 503 and records background failure when tracking-service is unavailable (Failure Scenario #7)', async () => {
    const dispatcherToken = makeToken('DISPATCHER');
    const vehicleId = '33333333-3333-4333-8333-333333333333';
    mockPrisma.vehicle.findFirst.mockResolvedValueOnce({ id: vehicleId, deletedAt: null });
    mockPrisma.backgroundJobFailure.create.mockResolvedValueOnce({});

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:8001'));

    const res = await request(app)
      .post('/api/v1/tracking/events')
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .send({
        eventId: 'evt-down-001',
        vehicleId,
        lat: 41.88,
        lng: -87.65,
        recordedAt: new Date().toISOString(),
        source: 'test',
      });

    fetchSpy.mockRestore();
    expect(res.status).toBe(503);
    expect(mockPrisma.backgroundJobFailure.create).toHaveBeenCalledTimes(1);
  });

  it('replays idempotent response when Idempotency-Key matches', async () => {
    const dispatcherToken = makeToken('DISPATCHER');
    const dispatchId = '11111111-1111-4111-8111-111111111111';
    const body = {
      driverId: '22222222-2222-4222-8222-222222222222',
      vehicleId: '33333333-3333-4333-8333-333333333333',
    };
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ method: 'POST', path: `/api/v1/dispatch/${dispatchId}/assign`, body }))
      .digest('hex');

    mockPrisma.idempotencyKey.findUnique.mockResolvedValueOnce({
      key: 'idem-key-123',
      requestHash,
      responseStatus: 200,
      responseBody: { id: dispatchId, status: 'ASSIGNED', replayed: true },
    });

    const res = await request(app)
      .post(`/api/v1/dispatch/${dispatchId}/assign`)
      .set('Authorization', `Bearer ${dispatcherToken}`)
      .set('Idempotency-Key', 'idem-key-123')
      .send(body);

    expect(res.status).toBe(200);
    expect(res.headers['x-idempotent-replay']).toBe('true');
    expect(res.body.replayed).toBe(true);
  });

  it('verifies carrier webhook HMAC signature without requiring Bearer auth (regression test for etaRouter leak)', async () => {
    const payload = JSON.stringify({ event: 'carrier.ping', trackingNumber: 'RS-2026-0001' });
    const sig = crypto
      .createHmac('sha256', env.WEBHOOK_SIGNING_SECRET)
      .update(payload)
      .digest('hex');

    const badRes = await request(app)
      .post('/api/v1/integrations/webhooks/carrier')
      .set('Content-Type', 'application/json')
      .set('x-routesphere-signature', 'sha256=bad')
      .send(payload);
    expect(badRes.status).toBe(401);

    const goodRes = await request(app)
      .post('/api/v1/integrations/webhooks/carrier')
      .set('Content-Type', 'application/json')
      .set('x-routesphere-signature', `sha256=${sig}`)
      .send(payload);
    expect(goodRes.status).toBe(202);
    expect(goodRes.body.verified).toBe(true);
  });

  it('allows assigned driver to submit POD after delivery completion while blocking unassigned drivers', async () => {
    const driverToken = makeToken('DRIVER', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', '55555555-5555-4555-8555-555555555555');
    const otherDriverToken = makeToken('DRIVER', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '66666666-6666-4666-8666-666666666666');
    const shipmentId = '77777777-7777-4777-8777-777777777777';

    mockPrisma.shipment.findFirst.mockResolvedValueOnce({
      id: shipmentId,
      customerId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      trackingNumber: 'RS-2026-POD',
      assignments: [{ driverId: '55555555-5555-4555-8555-555555555555', isActive: false }],
      dispatchOrders: [{ driverId: '55555555-5555-4555-8555-555555555555', status: 'COMPLETED' }],
    });

    const forbiddenRes = await request(app)
      .post(`/api/v1/deliveries/${shipmentId}/proof`)
      .set('Authorization', `Bearer ${otherDriverToken}`)
      .send({ recipientName: 'Sarah Jenkins' });
    expect(forbiddenRes.status).toBe(403);

    mockPrisma.shipment.findFirst.mockResolvedValueOnce({
      id: shipmentId,
      customerId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      trackingNumber: 'RS-2026-POD',
      assignments: [{ driverId: '55555555-5555-4555-8555-555555555555', isActive: false }],
      dispatchOrders: [{ driverId: '55555555-5555-4555-8555-555555555555', status: 'COMPLETED' }],
    });
    mockPrisma.$transaction.mockImplementationOnce(async (cb: (tx: typeof mockPrisma) => unknown) => {
      const tx = {
        ...mockPrisma,
        deliveryProof: { create: vi.fn().mockResolvedValue({ id: 'pod-1', recipientName: 'Sarah Jenkins' }) },
        notification: { create: vi.fn().mockResolvedValue({}) },
      };
      return cb(tx as never);
    });

    const okRes = await request(app)
      .post(`/api/v1/deliveries/${shipmentId}/proof`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ recipientName: 'Sarah Jenkins' });
    expect(okRes.status).toBe(201);
  });

  it('authenticates requests using HttpOnly rs_access_token cookie and uploads POD attachment', async () => {
    const token = makeToken('DRIVER', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', '55555555-5555-4555-8555-555555555555');
    const shipmentId = '77777777-7777-4777-8777-777777777777';
    mockPrisma.shipment.findFirst.mockResolvedValueOnce({ id: shipmentId, deletedAt: null });

    const pngBase64 = Buffer.from('fake-png-bytes').toString('base64');
    const upRes = await request(app)
      .post(`/api/v1/deliveries/${shipmentId}/proof/upload`)
      .set('Cookie', `rs_access_token=${token}`)
      .send({ fileName: 'pod.png', mimeType: 'image/png', contentBase64: pngBase64 });

    expect(upRes.status).toBe(201);
    expect(upRes.body.storageUrl).toContain('/api/v1/deliveries/attachments/');
  });
});
