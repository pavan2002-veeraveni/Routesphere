import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth, requireRole('FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR'));

analyticsRouter.get('/dashboard', async (_req, res, next) => {
  try {
    const [
      totalShipments,
      activeDeliveries,
      deliveredShipments,
      failedOrReturned,
      delayedEtaCount,
      availableVehicles,
      totalVehicles,
      activeDrivers,
      pendingDispatches,
      recentHistory,
    ] = await Promise.all([
      prisma.shipment.count({ where: { deletedAt: null } }),
      prisma.shipment.count({
        where: { deletedAt: null, status: { in: ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] } },
      }),
      prisma.shipment.count({ where: { deletedAt: null, status: 'DELIVERED' } }),
      prisma.shipment.count({ where: { deletedAt: null, status: { in: ['FAILED_DELIVERY', 'RETURNED'] } } }),
      prisma.etaPrediction.count({ where: { isDelayed: true } }),
      prisma.vehicle.count({ where: { deletedAt: null, status: 'AVAILABLE' } }),
      prisma.vehicle.count({ where: { deletedAt: null, status: { not: 'RETIRED' } } }),
      prisma.driver.count({ where: { deletedAt: null, status: { in: ['AVAILABLE', 'ON_DUTY'] } } }),
      prisma.dispatchOrder.count({ where: { status: 'PENDING' } }),
      prisma.shipmentStatusHistory.findMany({
        orderBy: { occurredAt: 'desc' },
        take: 10,
        include: {
          shipment: { select: { trackingNumber: true } },
          actor: { select: { firstName: true, lastName: true } },
        },
      }),
    ]);

    const completedDenominator = deliveredShipments + failedOrReturned;
    const deliverySuccessRate =
      completedDenominator > 0 ? Math.round((deliveredShipments / completedDenominator) * 1000) / 10 : 100;
    const inUseVehicles = totalVehicles - availableVehicles;
    const fleetUtilizationPct =
      totalVehicles > 0 ? Math.round((inUseVehicles / totalVehicles) * 1000) / 10 : 0;

    res.json({
      kpis: {
        totalShipments,
        activeDeliveries,
        deliveredShipments,
        delayedShipments: delayedEtaCount,
        availableVehicles,
        activeDrivers,
        pendingDispatches,
        deliverySuccessRate,
        fleetUtilizationPct,
      },
      recentActivities: recentHistory,
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/shipments', async (_req, res, next) => {
  try {
    const grouped = await prisma.shipment.groupBy({
      by: ['status'],
      where: { deletedAt: null },
      _count: { _all: true },
    });
    res.json({
      byStatus: grouped.map((g) => ({ status: g.status, count: g._count._all })),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/fleet', async (_req, res, next) => {
  try {
    const grouped = await prisma.vehicle.groupBy({
      by: ['status'],
      where: { deletedAt: null },
      _count: { _all: true },
    });
    const maintenanceCosts = await prisma.vehicleMaintenance.aggregate({
      _sum: { costUsd: true },
      _count: { _all: true },
    });
    res.json({
      byStatus: grouped.map((g) => ({ status: g.status, count: g._count._all })),
      maintenanceSummary: {
        totalRecords: maintenanceCosts._count._all,
        totalCostUsd: maintenanceCosts._sum.costUsd ?? 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/deliveries', async (_req, res, next) => {
  try {
    const [totalProofs, delayedCount, onTimeCount] = await Promise.all([
      prisma.deliveryProof.count(),
      prisma.etaPrediction.count({ where: { isDelayed: true } }),
      prisma.etaPrediction.count({ where: { isDelayed: false } }),
    ]);
    res.json({ totalProofs, delayedPredictions: delayedCount, onTimePredictions: onTimeCount });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/drivers', async (_req, res, next) => {
  try {
    const drivers = await prisma.driver.findMany({
      where: { deletedAt: null },
      include: {
        user: { select: { firstName: true, lastName: true } },
        _count: { select: { dispatchOrders: true, deliveryProofs: true } },
      },
    });
    res.json({
      drivers: drivers.map((d) => ({
        id: d.id,
        name: `${d.user.firstName} ${d.user.lastName}`,
        status: d.status,
        rating: d.rating,
        totalDispatches: d._count.dispatchOrders,
        completedProofs: d._count.deliveryProofs,
      })),
    });
  } catch (err) {
    next(err);
  }
});
