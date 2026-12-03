import { DispatchStatus, Prisma, ShipmentStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { ConflictError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta } from '../../utils/helpers';
import { recordAuditLog } from '../audit/audit.service';

export const dispatchService = {
  async list(query: { page: number; limit: number; status?: DispatchStatus }) {
    const where: Prisma.DispatchOrderWhereInput = query.status ? { status: query.status } : {};
    const [items, total] = await Promise.all([
      prisma.dispatchOrder.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: limitOrDefault(query.limit),
        orderBy: { createdAt: 'desc' },
        include: {
          shipment: { select: { id: true, trackingNumber: true, status: true, priority: true, totalWeightKg: true, totalVolumeM3: true, destinationAddress: true } },
          driver: { include: { user: { select: { firstName: true, lastName: true } } } },
          vehicle: { select: { id: true, plateNumber: true, make: true, model: true, maxWeightKg: true, maxVolumeM3: true } },
          route: { select: { id: true, name: true, totalDistanceKm: true, estimatedDurationMin: true } },
        },
      }),
      prisma.dispatchOrder.count({ where }),
    ]);
    return { data: items, meta: buildPaginationMeta(query.page, query.limit, total) };
  },

  async create(
    actorId: string,
    input: {
      shipmentId: string;
      scheduledStartAt: string;
      scheduledEndAt: string;
      routeId?: string;
      notes?: string;
    },
    requestId?: string
  ) {
    const shipment = await prisma.shipment.findFirst({ where: { id: input.shipmentId, deletedAt: null } });
    if (!shipment) throw new NotFoundError('Shipment not found');
    if (['DELIVERED', 'CANCELLED', 'RETURNED'].includes(shipment.status)) {
      throw new ConflictError(`Cannot create dispatch order for shipment in status ${shipment.status}`);
    }

    const dispatchNumber = `DSP-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const order = await prisma.dispatchOrder.create({
      data: {
        dispatchNumber,
        shipmentId: shipment.id,
        routeId: input.routeId,
        status: DispatchStatus.PENDING,
        scheduledStartAt: new Date(input.scheduledStartAt),
        scheduledEndAt: new Date(input.scheduledEndAt),
        notes: input.notes,
      },
      include: { shipment: true },
    });

    await recordAuditLog({
      actorId,
      action: 'DISPATCH_CREATED',
      entityType: 'DispatchOrder',
      entityId: order.id,
      afterState: { dispatchNumber: order.dispatchNumber, shipmentId: shipment.id },
      requestId,
    });

    return order;
  },

  /**
   * Concurrency-safe driver & vehicle assignment using database transaction + row-level FOR UPDATE locking.
   */
  async assign(
    dispatchId: string,
    actorId: string,
    input: { driverId: string; vehicleId: string; routeId?: string },
    requestId?: string
  ) {
    const assigned = await prisma.$transaction(async (tx) => {
      // Row-level locks to serialize concurrent assignment attempts on the same driver/vehicle/dispatch
      await tx.$queryRaw`SELECT id FROM dispatch_orders WHERE id = CAST(${dispatchId} AS uuid) FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM drivers WHERE id = CAST(${input.driverId} AS uuid) FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM vehicles WHERE id = CAST(${input.vehicleId} AS uuid) FOR UPDATE`;

      const order = await tx.dispatchOrder.findUnique({
        where: { id: dispatchId },
        include: { shipment: true },
      });
      if (!order) throw new NotFoundError('Dispatch order not found');
      if (order.status === DispatchStatus.CANCELLED || order.status === DispatchStatus.COMPLETED) {
        throw new ConflictError(`Cannot assign dispatch order in status ${order.status}`);
      }

      const driver = await tx.driver.findFirst({ where: { id: input.driverId, deletedAt: null } });
      if (!driver) throw new NotFoundError('Driver not found');
      if (driver.status === 'OFF_DUTY' || driver.status === 'SUSPENDED') {
        throw new ConflictError(`Driver is currently ${driver.status} and cannot be assigned`);
      }

      const vehicle = await tx.vehicle.findFirst({ where: { id: input.vehicleId, deletedAt: null } });
      if (!vehicle) throw new NotFoundError('Vehicle not found');
      if (vehicle.status === 'MAINTENANCE' || vehicle.status === 'RETIRED') {
        throw new ConflictError(`Vehicle is currently ${vehicle.status} and cannot be assigned`);
      }

      // Capacity checks
      if (order.shipment.totalWeightKg > vehicle.maxWeightKg) {
        throw new ConflictError(
          `Shipment weight (${order.shipment.totalWeightKg} kg) exceeds vehicle capacity (${vehicle.maxWeightKg} kg)`
        );
      }
      if (order.shipment.totalVolumeM3 > vehicle.maxVolumeM3) {
        throw new ConflictError(
          `Shipment volume (${order.shipment.totalVolumeM3} m3) exceeds vehicle capacity (${vehicle.maxVolumeM3} m3)`
        );
      }

      // Overlapping active assignment checks for driver & vehicle
      const driverConflict = await tx.dispatchOrder.findFirst({
        where: {
          id: { not: order.id },
          driverId: driver.id,
          status: { in: [DispatchStatus.ASSIGNED, DispatchStatus.ACTIVE] },
          scheduledStartAt: { lt: order.scheduledEndAt },
          scheduledEndAt: { gt: order.scheduledStartAt },
        },
      });
      if (driverConflict) {
        throw new ConflictError(
          `Driver already has overlapping dispatch ${driverConflict.dispatchNumber}`,
          { conflictingDispatchId: driverConflict.id }
        );
      }

      const vehicleConflict = await tx.dispatchOrder.findFirst({
        where: {
          id: { not: order.id },
          vehicleId: vehicle.id,
          status: { in: [DispatchStatus.ASSIGNED, DispatchStatus.ACTIVE] },
          scheduledStartAt: { lt: order.scheduledEndAt },
          scheduledEndAt: { gt: order.scheduledStartAt },
        },
      });
      if (vehicleConflict) {
        throw new ConflictError(
          `Vehicle already has overlapping dispatch ${vehicleConflict.dispatchNumber}`,
          { conflictingDispatchId: vehicleConflict.id }
        );
      }

      const updatedOrder = await tx.dispatchOrder.update({
        where: { id: order.id },
        data: {
          driverId: driver.id,
          vehicleId: vehicle.id,
          routeId: input.routeId ?? order.routeId,
          status: DispatchStatus.ASSIGNED,
          version: { increment: 1 },
        },
        include: { shipment: true, driver: true, vehicle: true },
      });

      await tx.shipmentAssignment.updateMany({
        where: { shipmentId: order.shipmentId, isActive: true },
        data: { isActive: false, unassignedAt: new Date() },
      });

      await tx.shipmentAssignment.create({
        data: {
          shipmentId: order.shipmentId,
          dispatchOrderId: order.id,
          driverId: driver.id,
          vehicleId: vehicle.id,
          isActive: true,
        },
      });

      await tx.driver.update({ where: { id: driver.id }, data: { status: 'ON_DUTY' } });
      await tx.vehicle.update({ where: { id: vehicle.id }, data: { status: 'IN_USE' } });

      if (['CREATED', 'CONFIRMED', 'READY_FOR_DISPATCH'].includes(order.shipment.status)) {
        await tx.shipment.update({
          where: { id: order.shipmentId },
          data: { status: ShipmentStatus.ASSIGNED },
        });
        await tx.shipmentStatusHistory.create({
          data: {
            shipmentId: order.shipmentId,
            fromStatus: order.shipment.status,
            toStatus: ShipmentStatus.ASSIGNED,
            actorId,
            reason: `Assigned via ${order.dispatchNumber}`,
          },
        });
      }

      return updatedOrder;
    });

    await recordAuditLog({
      actorId,
      action: 'DISPATCH_ASSIGNED',
      entityType: 'DispatchOrder',
      entityId: assigned.id,
      afterState: { driverId: input.driverId, vehicleId: input.vehicleId },
      requestId,
    });

    return assigned;
  },

  async cancel(dispatchId: string, actorId: string, reason?: string, requestId?: string) {
    const order = await prisma.dispatchOrder.findUnique({ where: { id: dispatchId } });
    if (!order) throw new NotFoundError('Dispatch order not found');
    if (order.status === DispatchStatus.COMPLETED || order.status === DispatchStatus.CANCELLED) {
      throw new ConflictError(`Dispatch order is already ${order.status}`);
    }

    const cancelled = await prisma.$transaction(async (tx) => {
      const updated = await tx.dispatchOrder.update({
        where: { id: order.id },
        data: { status: DispatchStatus.CANCELLED, notes: reason ?? order.notes },
      });
      await tx.shipmentAssignment.updateMany({
        where: { dispatchOrderId: order.id, isActive: true },
        data: { isActive: false, unassignedAt: new Date() },
      });
      if (order.driverId) {
        await tx.driver.update({ where: { id: order.driverId }, data: { status: 'AVAILABLE' } });
      }
      if (order.vehicleId) {
        await tx.vehicle.update({ where: { id: order.vehicleId }, data: { status: 'AVAILABLE' } });
      }
      return updated;
    });

    await recordAuditLog({
      actorId,
      action: 'DISPATCH_CANCELLED',
      entityType: 'DispatchOrder',
      entityId: order.id,
      afterState: { reason },
      requestId,
    });

    return cancelled;
  },
};

function limitOrDefault(limit: number): number {
  return Math.min(Math.max(limit || 20, 1), 100);
}
