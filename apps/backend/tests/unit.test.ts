import crypto from 'crypto';
import { describe, expect, it, vi } from 'vitest';
import { assertValidShipmentTransition, isValidShipmentTransition } from '../src/modules/shipments/shipment.stateMachine';
import { CircuitBreaker } from '../src/shared/circuitBreaker';
import { ConflictError } from '../src/shared/errors';
import { integrationsService } from '../src/modules/integrations/integrations.service';

describe('Shipment State Machine', () => {
  it('allows valid lifecycle progression', () => {
    expect(isValidShipmentTransition('CREATED', 'CONFIRMED')).toBe(true);
    expect(isValidShipmentTransition('READY_FOR_DISPATCH', 'ASSIGNED')).toBe(true);
    expect(isValidShipmentTransition('IN_TRANSIT', 'OUT_FOR_DELIVERY')).toBe(true);
    expect(isValidShipmentTransition('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true);
  });

  it('rejects illegal transitions such as CREATED -> DELIVERED or DELIVERED -> CANCELLED', () => {
    expect(() => assertValidShipmentTransition('CREATED', 'DELIVERED')).toThrow(ConflictError);
    expect(() => assertValidShipmentTransition('DELIVERED', 'CANCELLED')).toThrow(ConflictError);
    expect(() => assertValidShipmentTransition('CANCELLED', 'IN_TRANSIT')).toThrow(ConflictError);
  });
});

describe('Circuit Breaker & Integration Resilience', () => {
  it('opens circuit after threshold failures and resets cleanly', async () => {
    const cb = new CircuitBreaker('test-service', 2, 60000);
    await expect(cb.execute(async () => { throw new Error('boom-1'); })).rejects.toThrow('boom-1');
    expect(cb.getState()).toBe('CLOSED');
    await expect(cb.execute(async () => { throw new Error('boom-2'); })).rejects.toThrow('boom-2');
    expect(cb.getState()).toBe('OPEN');
    await expect(cb.execute(async () => 'ok')).rejects.toThrow('Circuit breaker OPEN');
    cb.reset();
    expect(await cb.execute(async () => 'recovered')).toBe('recovered');
  });

  it('verifies HMAC-SHA256 webhook signatures securely', () => {
    const payload = JSON.stringify({ event: 'carrier.delivered', trackingNumber: 'RS-2026-0001' });
    const sig = crypto
      .createHmac('sha256', 'dev_webhook_signing_secret_change_me')
      .update(payload)
      .digest('hex');

    expect(integrationsService.verifyWebhookSignature(payload, `sha256=${sig}`)).toBe(true);
    expect(integrationsService.verifyWebhookSignature(payload, 'sha256=deadbeef')).toBe(false);
    expect(integrationsService.verifyWebhookSignature(payload, undefined)).toBe(false);
  });

  it('reports explicit mock/sandbox integration status and handles provider outage', async () => {
    const status = integrationsService.getStatus();
    expect(status.mapsGeocoding.mode).toBe('mock');
    expect(status.mapsGeocoding.productionConnected).toBe(false);

    const geo = await integrationsService.geocodeAddress('1200 W Fulton Market, Chicago, IL');
    expect(geo.simulated).toBe(true);
    expect(geo.data.lat).toBeGreaterThan(40);

    // Simulate notification outage (Failure Scenario #9)
    await expect(
      integrationsService.sendExternalNotification(
        { recipient: 'c@example.com', channel: 'EMAIL', subject: 'Hi', body: 'Test' },
        'req-1',
        true
      )
    ).rejects.toThrow('Simulated notification provider outage');
  });
});

describe('Background Workers & Failure Recording', () => {
  it('detectDelayedShipments flags overdue shipments and records notifications', async () => {
    const { prisma } = await import('../src/config/prisma');
    const { detectDelayedShipments } = await import('../src/workers/runner');

    const findManySpy = vi.spyOn(prisma.shipment, 'findMany').mockResolvedValueOnce([
      {
        id: 'ship-overdue-1',
        trackingNumber: 'RS-2026-DELAY',
        customerId: 'cust-1',
        scheduledDeliveryAt: new Date(Date.now() - 30 * 60000),
      } as never,
    ]);
    const etaCreateSpy = vi.spyOn(prisma.etaPrediction, 'create').mockResolvedValueOnce({} as never);
    const notifCreateSpy = vi.spyOn(prisma.notification, 'create').mockResolvedValueOnce({} as never);

    const res = await detectDelayedShipments();
    expect(res.flaggedCount).toBe(1);
    expect(etaCreateSpy).toHaveBeenCalledTimes(1);
    expect(notifCreateSpy).toHaveBeenCalledTimes(1);

    findManySpy.mockRestore();
    etaCreateSpy.mockRestore();
    notifCreateSpy.mockRestore();
  });

  it('recordJobFailure persists failed job details to background_job_failures (Failure Scenario #10)', async () => {
    const { prisma } = await import('../src/config/prisma');
    const { recordJobFailure } = await import('../src/workers/runner');

    const failSpy = vi.spyOn(prisma.backgroundJobFailure, 'create').mockResolvedValueOnce({} as never);
    await recordJobFailure(
      'notification-delivery',
      { id: 'job-99', name: 'send-notification', data: { recipient: 'a@b.com' }, attemptsMade: 3 } as never,
      new Error('SMTP timeout')
    );

    expect(failSpy).toHaveBeenCalledTimes(1);
    failSpy.mockRestore();
  });
});
