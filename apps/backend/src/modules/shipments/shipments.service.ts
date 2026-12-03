import { Prisma, ShipmentPriority, ShipmentStatus, StopType } from '@prisma/client';
import { RoleName } from '@routesphere/shared-types';
import { prisma } from '../../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta } from '../../utils/helpers';
import { recordAuditLog } from '../audit/audit.service';
import { assertValidShipmentTransition } from './shipment.stateMachine';

export interface AuthContext {
  id: string;
  role: RoleName;
  driverId?: string | null;
}

function assertShipmentAccess(
  shipment: { customerId: string; assignments?: Array<{ driverId: string; isActive: boolean }> },
  actor: AuthContext
): void {
  if (actor.role === 'CUSTOMER' && shipment.customerId !== actor.id) {
    throw new ForbiddenError('Customers can only access their own shipments');
  }
  if (actor.role === 'DRIVER') {
    const assigned = shipment.assignments?.some((a) => a.isActive && a.driverId === actor.driverId);
    if (!assigned) {
      throw new ForbiddenError('Drivers can only access shipments assigned to them');
    }
  }
}

export const shipmentsService = {
  async list(
    actor: AuthContext,
    query: { page: number; limit: number; search?: string; status?: ShipmentStatus; priority?: ShipmentPriority }
  ) {
    const where: Prisma.ShipmentWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.search
        ? {
            OR: [
              { trackingNumber: { contains: query.search, mode: 'insensitive' } },
              { originAddress: { contains: query.search, mode: 'insensitive' } },
              { destinationAddress: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(actor.role === 'CUSTOMER' ? { customerId: actor.id } : {}),
      ...(actor.role === 'DRIVER'
        ? {
            assignments: {
              some: { driverId: actor.driverId ?? '00000000-0000-0000-0000-000000000000', isActive: true },
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.shipment.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, firstName: true, lastName: true, email: true } },
          stops: { orderBy: { stopOrder: 'asc' } },
          assignments: {
            where: { isActive: true },
            include: {
              driver: { include: { user: { select: { firstName: true, lastName: true } } } },
              vehicle: { select: { id: true, plateNumber: true, make: true, model: true } },
            },
          },
          etaPredictions: { orderBy: { calculatedAt: 'desc' }, take: 1 },
        },
      }),
      prisma.shipment.count({ where }),
    ]);

    return { data: items, meta: buildPaginationMeta(query.page, query.limit, total) };
  },

  async getById(id: string, actor: AuthContext) {
    const shipment = await prisma.shipment.findFirst({
      where: { id, deletedAt: null },
      include: {
        customer: { select: { id: true, firstName: true, lastName: true, email: true } },
        items: true,
        stops: { orderBy: { stopOrder: 'asc' } },
        statusHistory: {
          orderBy: { occurredAt: 'desc' },
          include: { actor: { select: { id: true, firstName: true, lastName: true } } },
        },
        assignments: {
          where: { isActive: true },
          include: {
            driver: { include: { user: { select: { firstName: true, lastName: true, phone: true } } } },
            vehicle: true,
          },
        },
        etaPredictions: { orderBy: { calculatedAt: 'desc' }, take: 3 },
        deliveryProofs: { include: { signature: true, attachments: true } },
      },
    });
    if (!shipment) throw new NotFoundError('Shipment not found');
    assertShipmentAccess(shipment, actor);
    return shipment;
  },

  async create(
    actor: AuthContext,
    input: {
      customerId?: string;
      originWarehouseId?: string;
      priority?: ShipmentPriority;
      originAddress: string;
      originLat: number;
      originLng: number;
      destinationAddress: string;
      destinationLat: number;
      destinationLng: number;
      scheduledPickupAt: string;
      scheduledDeliveryAt: string;
      notes?: string;
      items?: Array<{ sku: string; description: string; quantity: number; weightKg: number; volumeM3: number; hazmat?: boolean }>;
      stops?: Array<{
        stopOrder: number;
        stopType: StopType;
        address: string;
        lat: number;
        lng: number;
        windowStart?: string;
        windowEnd?: string;
        serviceMinutes?: number;
      }>;
    },
    requestId?: string
  ) {
    const customerId = actor.role === 'CUSTOMER' ? actor.id : input.customerId ?? actor.id;
    const items = input.items ?? [];
    const totalWeightKg = items.reduce((sum, i) => sum + i.weightKg * i.quantity, 0) || 100;
    const totalVolumeM3 = items.reduce((sum, i) => sum + i.volumeM3 * i.quantity, 0) || 1.0;

    const trackingNumber = `RS-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const stopsData =
      input.stops && input.stops.length > 0
        ? input.stops.map((s) => ({
            stopOrder: s.stopOrder,
            stopType: s.stopType,
            address: s.address,
            lat: s.lat,
            lng: s.lng,
            windowStart: s.windowStart ? new Date(s.windowStart) : undefined,
            windowEnd: s.windowEnd ? new Date(s.windowEnd) : undefined,
            serviceMinutes: s.serviceMinutes ?? 10,
          }))
        : [
            {
              stopOrder: 1,
              stopType: StopType.PICKUP,
              address: input.originAddress,
              lat: input.originLat,
              lng: input.originLng,
            },
            {
              stopOrder: 2,
              stopType: StopType.DELIVERY,
              address: input.destinationAddress,
              lat: input.destinationLat,
              lng: input.destinationLng,
            },
          ];

    const created = await prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.create({
        data: {
          trackingNumber,
          customerId,
          createdById: actor.id,
          originWarehouseId: input.originWarehouseId,
          status: ShipmentStatus.CREATED,
          priority: input.priority ?? ShipmentPriority.NORMAL,
          totalWeightKg,
          totalVolumeM3,
          originAddress: input.originAddress,
          originLat: input.originLat,
          originLng: input.originLng,
          destinationAddress: input.destinationAddress,
          destinationLat: input.destinationLat,
          destinationLng: input.destinationLng,
          scheduledPickupAt: new Date(input.scheduledPickupAt),
          scheduledDeliveryAt: new Date(input.scheduledDeliveryAt),
          notes: input.notes,
          items: items.length > 0 ? { create: items } : undefined,
          stops: { create: stopsData },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: ShipmentStatus.CREATED,
              actorId: actor.id,
              reason: 'Shipment created',
            },
          },
        },
        include: { items: true, stops: true },
      });

      await tx.shipmentTrackingEvent.create({
        data: {
          shipmentId: shipment.id,
          eventType: 'SHIPMENT_CREATED',
          description: `Shipment ${shipment.trackingNumber} registered`,
          lat: input.originLat,
          lng: input.originLng,
        },
      });

      return shipment;
    });

    await recordAuditLog({
      actorId: actor.id,
      action: 'SHIPMENT_CREATED',
      entityType: 'Shipment',
      entityId: created.id,
      afterState: { trackingNumber: created.trackingNumber, status: created.status },
      requestId,
    });

    return created;
  },

  async updateStatusOrDetails(
    id: string,
    actor: AuthContext,
    input: { status?: ShipmentStatus; priority?: ShipmentPriority; notes?: string; reason?: string },
    requestId?: string
  ) {
    const existing = await prisma.shipment.findFirst({
      where: { id, deletedAt: null },
      include: { assignments: { where: { isActive: true } } },
    });
    if (!existing) throw new NotFoundError('Shipment not found');
    assertShipmentAccess(existing, actor);

    if (input.status) {
      assertValidShipmentTransition(existing.status, input.status);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const s = await tx.shipment.update({
        where: { id: existing.id },
        data: {
          ...(input.status ? { status: input.status } : {}),
          ...(input.priority ? { priority: input.priority } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.status === ShipmentStatus.DELIVERED ? { actualDeliveredAt: new Date() } : {}),
          ...(input.status === ShipmentStatus.CANCELLED ? { cancelledReason: input.reason ?? 'Cancelled by operator' } : {}),
        },
      });

      if (input.status) {
        await tx.shipmentStatusHistory.create({
          data: {
            shipmentId: existing.id,
            fromStatus: existing.status,
            toStatus: input.status,
            actorId: actor.id,
            reason: input.reason,
          },
        });
        await tx.shipmentTrackingEvent.create({
          data: {
            shipmentId: existing.id,
            eventType: `STATUS_${input.status}`,
            description: `Status transitioned from ${existing.status} to ${input.status}`,
          },
        });
      }

      if (input.status === ShipmentStatus.CANCELLED) {
        await tx.shipmentAssignment.updateMany({
          where: { shipmentId: existing.id, isActive: true },
          data: { isActive: false, unassignedAt: new Date() },
        });
        await tx.dispatchOrder.updateMany({
          where: { shipmentId: existing.id, status: { in: ['PENDING', 'ASSIGNED', 'ACTIVE'] } },
          data: { status: 'CANCELLED' },
        });
      }

      return s;
    });

    await recordAuditLog({
      actorId: actor.id,
      action: 'SHIPMENT_UPDATED',
      entityType: 'Shipment',
      entityId: existing.id,
      beforeState: { status: existing.status },
      afterState: { status: updated.status },
      requestId,
    });

    return updated;
  },

  async cancel(id: string, actor: AuthContext, reason?: string, requestId?: string) {
    const existing = await prisma.shipment.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundError('Shipment not found');
    if (actor.role === 'CUSTOMER' && existing.customerId !== actor.id) {
      throw new ForbiddenError('Cannot cancel another customer shipment');
    }
    if (existing.status === ShipmentStatus.DELIVERED || existing.status === ShipmentStatus.CANCELLED) {
      throw new ConflictError(`Shipment in status ${existing.status} cannot be cancelled`);
    }
    return this.updateStatusOrDetails(id, actor, { status: ShipmentStatus.CANCELLED, reason }, requestId);
  },

  async getHistory(id: string, actor: AuthContext) {
    const shipment = await prisma.shipment.findFirst({
      where: { id, deletedAt: null },
      include: { assignments: { where: { isActive: true } } },
    });
    if (!shipment) throw new NotFoundError('Shipment not found');
    assertShipmentAccess(shipment, actor);

    return prisma.shipmentStatusHistory.findMany({
      where: { shipmentId: id },
      orderBy: { occurredAt: 'asc' },
      include: { actor: { select: { id: true, firstName: true, lastName: true } } },
    });
  },

  async getTracking(id: string, actor: AuthContext) {
    const shipment = await prisma.shipment.findFirst({
      where: { id, deletedAt: null },
      include: {
        assignments: { where: { isActive: true }, include: { vehicle: { include: { latestLocation: true } } } },
        trackingEvents: { orderBy: { occurredAt: 'desc' }, take: 50 },
        etaPredictions: { orderBy: { calculatedAt: 'desc' }, take: 1 },
      },
    });
    if (!shipment) throw new NotFoundError('Shipment not found');
    assertShipmentAccess(shipment, actor);

    const activeAssignment = shipment.assignments[0] ?? null;
    return {
      shipmentId: shipment.id,
      trackingNumber: shipment.trackingNumber,
      status: shipment.status,
      latestVehicleLocation: activeAssignment?.vehicle?.latestLocation ?? null,
      latestEta: shipment.etaPredictions[0] ?? null,
      events: shipment.trackingEvents,
    };
  },
};
