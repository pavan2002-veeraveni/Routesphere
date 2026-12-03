import { PrismaClient, RoleName, ShipmentStatus, ShipmentPriority, StopType, VehicleStatus, DriverStatus, DispatchStatus, MaintenanceStatus, WarehouseOperationType } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding RouteSphere PostgreSQL database...');

  // 1. Roles & Permissions
  const roleDefs: Array<{ name: RoleName; description: string }> = [
    { name: 'FLEET_ADMIN', description: 'Full fleet, user, and operational administration' },
    { name: 'DISPATCHER', description: 'Shipment, route, and dispatch operations' },
    { name: 'DRIVER', description: 'Assigned route execution, GPS updates, and POD submission' },
    { name: 'WAREHOUSE_OPERATOR', description: 'Warehouse inventory and inbound/outbound operations' },
    { name: 'CUSTOMER', description: 'Authorized shipment creation and tracking' },
  ];

  const roles: Record<RoleName, string> = {} as Record<RoleName, string>;
  for (const r of roleDefs) {
    const role = await prisma.role.upsert({
      where: { name: r.name },
      update: { description: r.description },
      create: r,
    });
    roles[r.name] = role.id;
  }

  const permissionCodes = [
    'users:manage',
    'shipments:read',
    'shipments:write',
    'fleet:read',
    'fleet:manage',
    'drivers:read',
    'drivers:manage',
    'warehouses:read',
    'warehouses:manage',
    'routes:manage',
    'dispatch:manage',
    'tracking:ingest',
    'tracking:read',
    'deliveries:update',
    'analytics:read',
  ];

  const perms: Record<string, string> = {};
  for (const code of permissionCodes) {
    const p = await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, description: `Permission for ${code}` },
    });
    perms[code] = p.id;
  }

  const rolePermMap: Record<RoleName, string[]> = {
    FLEET_ADMIN: permissionCodes,
    DISPATCHER: [
      'shipments:read', 'shipments:write', 'fleet:read', 'drivers:read',
      'warehouses:read', 'routes:manage', 'dispatch:manage', 'tracking:read', 'analytics:read',
    ],
    DRIVER: ['shipments:read', 'tracking:ingest', 'tracking:read', 'deliveries:update'],
    WAREHOUSE_OPERATOR: ['shipments:read', 'shipments:write', 'warehouses:read', 'warehouses:manage'],
    CUSTOMER: ['shipments:read', 'shipments:write', 'tracking:read'],
  };

  for (const [roleName, codes] of Object.entries(rolePermMap) as Array<[RoleName, string[]]>) {
    for (const code of codes) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: roles[roleName], permissionId: perms[code] } },
        update: {},
        create: { roleId: roles[roleName], permissionId: perms[code] },
      });
    }
  }

  // 2. Users (Synthetic Demo Accounts — password: Password123!)
  const passwordHash = await bcrypt.hash('Password123!', 10);

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@routesphere.local' },
    update: {},
    create: {
      email: 'admin@routesphere.local',
      passwordHash,
      firstName: 'Elena',
      lastName: 'Vance',
      phone: '+1-555-0100',
      roleId: roles.FLEET_ADMIN,
    },
  });

  const dispatcherUser = await prisma.user.upsert({
    where: { email: 'dispatcher@routesphere.local' },
    update: {},
    create: {
      email: 'dispatcher@routesphere.local',
      passwordHash,
      firstName: 'Marcus',
      lastName: 'Chen',
      phone: '+1-555-0101',
      roleId: roles.DISPATCHER,
    },
  });

  const driverUser1 = await prisma.user.upsert({
    where: { email: 'driver1@routesphere.local' },
    update: {},
    create: {
      email: 'driver1@routesphere.local',
      passwordHash,
      firstName: 'Liam',
      lastName: 'OConnor',
      phone: '+1-555-0102',
      roleId: roles.DRIVER,
    },
  });

  const driverUser2 = await prisma.user.upsert({
    where: { email: 'driver2@routesphere.local' },
    update: {},
    create: {
      email: 'driver2@routesphere.local',
      passwordHash,
      firstName: 'Priya',
      lastName: 'Nair',
      phone: '+1-555-0103',
      roleId: roles.DRIVER,
    },
  });

  const warehouseUser = await prisma.user.upsert({
    where: { email: 'warehouse@routesphere.local' },
    update: {},
    create: {
      email: 'warehouse@routesphere.local',
      passwordHash,
      firstName: 'Carlos',
      lastName: 'Rivera',
      phone: '+1-555-0104',
      roleId: roles.WAREHOUSE_OPERATOR,
    },
  });

  const customerUser = await prisma.user.upsert({
    where: { email: 'customer@routesphere.local' },
    update: {},
    create: {
      email: 'customer@routesphere.local',
      passwordHash,
      firstName: 'Sarah',
      lastName: 'Jenkins',
      phone: '+1-555-0105',
      roleId: roles.CUSTOMER,
    },
  });

  // 3. Warehouses & Zones & Inventory
  const whChicago = await prisma.warehouse.upsert({
    where: { code: 'WH-ORD-01' },
    update: {},
    create: {
      code: 'WH-ORD-01',
      name: 'Chicago Central Hub',
      address: '1200 W Fulton Market, Chicago, IL 60607',
      city: 'Chicago',
      state: 'IL',
      country: 'US',
      lat: 41.8868,
      lng: -87.6572,
      capacityUnits: 5000,
    },
  });

  const whMilwaukee = await prisma.warehouse.upsert({
    where: { code: 'WH-MKE-02' },
    update: {},
    create: {
      code: 'WH-MKE-02',
      name: 'Milwaukee North Depot',
      address: '400 E Erie St, Milwaukee, WI 53202',
      city: 'Milwaukee',
      state: 'WI',
      country: 'US',
      lat: 43.0306,
      lng: -87.9056,
      capacityUnits: 3200,
    },
  });

  const zoneA = await prisma.warehouseZone.upsert({
    where: { warehouseId_code: { warehouseId: whChicago.id, code: 'ZONE-A' } },
    update: {},
    create: { warehouseId: whChicago.id, code: 'ZONE-A', name: 'Cold Chain & Pharma', zoneType: 'REFRIGERATED', capacity: 800 },
  });

  await prisma.warehouseInventory.upsert({
    where: { warehouseId_sku: { warehouseId: whChicago.id, sku: 'SKU-MED-400' } },
    update: {},
    create: { warehouseId: whChicago.id, zoneId: zoneA.id, sku: 'SKU-MED-400', itemName: 'Insulated Medical Kits', quantity: 240, unitWeightKg: 4.5 },
  });

  // 4. Vehicles & Maintenance
  const veh1 = await prisma.vehicle.upsert({
    where: { vin: '1HTMKADN85H100001' },
    update: {},
    create: {
      vin: '1HTMKADN85H100001',
      plateNumber: 'RS-TRK-101',
      make: 'Freightliner',
      model: 'M2 106 Box Truck',
      year: 2024,
      vehicleType: 'BOX_TRUCK',
      maxWeightKg: 4500,
      maxVolumeM3: 28,
      currentOdometerKm: 42150,
      status: VehicleStatus.IN_USE,
      homeWarehouseId: whChicago.id,
    },
  });

  const veh2 = await prisma.vehicle.upsert({
    where: { vin: '1FTBR1C89MKA20002' },
    update: {},
    create: {
      vin: '1FTBR1C89MKA20002',
      plateNumber: 'RS-VAN-204',
      make: 'Ford',
      model: 'E-Transit Cargo Van',
      year: 2025,
      vehicleType: 'CARGO_VAN',
      maxWeightKg: 1600,
      maxVolumeM3: 12,
      currentOdometerKm: 12480,
      status: VehicleStatus.AVAILABLE,
      homeWarehouseId: whChicago.id,
    },
  });

  const veh3 = await prisma.vehicle.upsert({
    where: { vin: '3AKJHHDR8KSLA3003' },
    update: {},
    create: {
      vin: '3AKJHHDR8KSLA3003',
      plateNumber: 'RS-TRK-309',
      make: 'Volvo',
      model: 'VNL 760',
      year: 2023,
      vehicleType: 'SEMI_TRUCK',
      maxWeightKg: 18000,
      maxVolumeM3: 75,
      currentOdometerKm: 98400,
      status: VehicleStatus.MAINTENANCE,
      homeWarehouseId: whMilwaukee.id,
    },
  });

  const existingMaint = await prisma.vehicleMaintenance.findFirst({ where: { vehicleId: veh3.id, maintenanceType: 'PREVENTIVE_INSPECTION' } });
  if (!existingMaint) {
    await prisma.vehicleMaintenance.create({
      data: {
        vehicleId: veh3.id,
        maintenanceType: 'PREVENTIVE_INSPECTION',
        description: '100,000 km brake pad replacement and air-line inspection',
        status: MaintenanceStatus.IN_PROGRESS,
        scheduledDate: new Date(),
        odometerAtService: 98400,
        costUsd: 680,
        vendorName: 'Midwest Fleet Care',
      },
    });
  }

  // 5. Drivers
  const driver1 = await prisma.driver.upsert({
    where: { userId: driverUser1.id },
    update: {},
    create: {
      userId: driverUser1.id,
      licenseNumber: 'IL-CDL-884210',
      licenseClass: 'CDL-A',
      licenseExpiry: new Date(Date.now() + 365 * 24 * 3600 * 1000),
      phone: '+1-555-0102',
      status: DriverStatus.ON_DUTY,
      rating: 4.9,
    },
  });

  const driver2 = await prisma.driver.upsert({
    where: { userId: driverUser2.id },
    update: {},
    create: {
      userId: driverUser2.id,
      licenseNumber: 'IL-CDL-991042',
      licenseClass: 'CDL-B',
      licenseExpiry: new Date(Date.now() + 500 * 24 * 3600 * 1000),
      phone: '+1-555-0103',
      status: DriverStatus.AVAILABLE,
      rating: 4.8,
    },
  });

  // 6. Shipments (In-transit, Ready for Dispatch, Delivered)
  const now = Date.now();
  const ship1 = await prisma.shipment.upsert({
    where: { trackingNumber: 'RS-2026-0001' },
    update: {},
    create: {
      trackingNumber: 'RS-2026-0001',
      customerId: customerUser.id,
      createdById: dispatcherUser.id,
      originWarehouseId: whChicago.id,
      status: ShipmentStatus.IN_TRANSIT,
      priority: ShipmentPriority.HIGH,
      totalWeightKg: 420,
      totalVolumeM3: 3.2,
      originAddress: '1200 W Fulton Market, Chicago, IL 60607',
      originLat: 41.8868,
      originLng: -87.6572,
      destinationAddress: '400 E Erie St, Milwaukee, WI 53202',
      destinationLat: 43.0306,
      destinationLng: -87.9056,
      scheduledPickupAt: new Date(now - 2 * 3600 * 1000),
      scheduledDeliveryAt: new Date(now + 2 * 3600 * 1000),
      notes: 'Temperature-controlled medical supplies',
      items: {
        create: [
          { sku: 'SKU-MED-400', description: 'Insulated Medical Kits', quantity: 40, weightKg: 180, volumeM3: 1.5, hazmat: false },
          { sku: 'SKU-LAB-102', description: 'Diagnostic Reagents', quantity: 24, weightKg: 240, volumeM3: 1.7, hazmat: false },
        ],
      },
      stops: {
        create: [
          {
            stopOrder: 1,
            stopType: StopType.PICKUP,
            address: '1200 W Fulton Market, Chicago, IL 60607',
            lat: 41.8868,
            lng: -87.6572,
            contactName: 'Carlos Rivera',
            status: 'COMPLETED',
            arrivedAt: new Date(now - 2 * 3600 * 1000),
            departedAt: new Date(now - 1.5 * 3600 * 1000),
          },
          {
            stopOrder: 2,
            stopType: StopType.DELIVERY,
            address: '400 E Erie St, Milwaukee, WI 53202',
            lat: 43.0306,
            lng: -87.9056,
            contactName: 'Sarah Jenkins',
            windowStart: new Date(now),
            windowEnd: new Date(now + 3 * 3600 * 1000),
            status: 'PENDING',
          },
        ],
      },
      statusHistory: {
        create: [
          { fromStatus: null, toStatus: ShipmentStatus.CREATED, actorId: dispatcherUser.id, reason: 'Initial creation' },
          { fromStatus: ShipmentStatus.CREATED, toStatus: ShipmentStatus.ASSIGNED, actorId: dispatcherUser.id, reason: 'Assigned to Liam OConnor' },
          { fromStatus: ShipmentStatus.ASSIGNED, toStatus: ShipmentStatus.IN_TRANSIT, actorId: driverUser1.id, reason: 'Departed Chicago hub' },
        ],
      },
    },
  });

  const ship2 = await prisma.shipment.upsert({
    where: { trackingNumber: 'RS-2026-0002' },
    update: {},
    create: {
      trackingNumber: 'RS-2026-0002',
      customerId: customerUser.id,
      createdById: dispatcherUser.id,
      originWarehouseId: whChicago.id,
      status: ShipmentStatus.READY_FOR_DISPATCH,
      priority: ShipmentPriority.URGENT,
      totalWeightKg: 310,
      totalVolumeM3: 2.1,
      originAddress: '1200 W Fulton Market, Chicago, IL 60607',
      originLat: 41.8868,
      originLng: -87.6572,
      destinationAddress: '201 E Randolph St, Chicago, IL 60602',
      destinationLat: 41.8842,
      destinationLng: -87.6214,
      scheduledPickupAt: new Date(now + 30 * 60 * 1000),
      scheduledDeliveryAt: new Date(now + 4 * 3600 * 1000),
      notes: 'Downtown urgent retail replenishment',
      items: {
        create: [{ sku: 'SKU-RET-880', description: 'POS Terminals & Electronics', quantity: 15, weightKg: 310, volumeM3: 2.1, hazmat: false }],
      },
      stops: {
        create: [
          { stopOrder: 1, stopType: StopType.PICKUP, address: '1200 W Fulton Market, Chicago, IL', lat: 41.8868, lng: -87.6572 },
          { stopOrder: 2, stopType: StopType.DELIVERY, address: '201 E Randolph St, Chicago, IL', lat: 41.8842, lng: -87.6214 },
        ],
      },
    },
  });

  const ship3 = await prisma.shipment.upsert({
    where: { trackingNumber: 'RS-2026-0003' },
    update: {},
    create: {
      trackingNumber: 'RS-2026-0003',
      customerId: customerUser.id,
      createdById: dispatcherUser.id,
      originWarehouseId: whChicago.id,
      status: ShipmentStatus.DELIVERED,
      priority: ShipmentPriority.NORMAL,
      totalWeightKg: 150,
      totalVolumeM3: 1.0,
      originAddress: '1200 W Fulton Market, Chicago, IL 60607',
      originLat: 41.8868,
      originLng: -87.6572,
      destinationAddress: '1601 N Milwaukee Ave, Chicago, IL 60647',
      destinationLat: 41.9103,
      destinationLng: -87.6775,
      scheduledPickupAt: new Date(now - 24 * 3600 * 1000),
      scheduledDeliveryAt: new Date(now - 20 * 3600 * 1000),
      actualDeliveredAt: new Date(now - 20.5 * 3600 * 1000),
    },
  });

  // 7. Route & Dispatch Order for ship1
  let route1 = await prisma.route.findFirst({ where: { name: 'I-94 North Corridor #101' } });
  if (!route1) {
    route1 = await prisma.route.create({
      data: {
        name: 'I-94 North Corridor #101',
        vehicleId: veh1.id,
        driverId: driver1.id,
        status: 'ACTIVE',
        totalDistanceKm: 148.5,
        estimatedDurationMin: 125,
      },
    });
  }

  const disp1 = await prisma.dispatchOrder.upsert({
    where: { dispatchNumber: 'DSP-2026-0001' },
    update: {},
    create: {
      dispatchNumber: 'DSP-2026-0001',
      shipmentId: ship1.id,
      driverId: driver1.id,
      vehicleId: veh1.id,
      routeId: route1.id,
      status: DispatchStatus.ACTIVE,
      scheduledStartAt: new Date(now - 2 * 3600 * 1000),
      scheduledEndAt: new Date(now + 2 * 3600 * 1000),
      actualStartAt: new Date(now - 1.5 * 3600 * 1000),
    },
  });

  const existingAssign = await prisma.shipmentAssignment.findFirst({ where: { dispatchOrderId: disp1.id, isActive: true } });
  if (!existingAssign) {
    await prisma.shipmentAssignment.create({
      data: {
        shipmentId: ship1.id,
        dispatchOrderId: disp1.id,
        driverId: driver1.id,
        vehicleId: veh1.id,
        isActive: true,
      },
    });
  }

  // 8. GPS Telemetry & Latest Projection
  await prisma.gpsEvent.upsert({
    where: { eventId: 'seed-evt-veh1-001' },
    update: {},
    create: {
      eventId: 'seed-evt-veh1-001',
      vehicleId: veh1.id,
      driverId: driver1.id,
      lat: 42.3601,
      lng: -87.8406,
      speedKmh: 84.5,
      heading: 355,
      accuracyM: 6.2,
      recordedAt: new Date(now - 5 * 60 * 1000),
      source: 'seed-gps-simulator',
      isValid: true,
    },
  });

  await prisma.vehicleLatestLocation.upsert({
    where: { vehicleId: veh1.id },
    update: {},
    create: {
      vehicleId: veh1.id,
      lastEventId: 'seed-evt-veh1-001',
      lat: 42.3601,
      lng: -87.8406,
      speedKmh: 84.5,
      heading: 355,
      accuracyM: 6.2,
      recordedAt: new Date(now - 5 * 60 * 1000),
      receivedAt: new Date(now - 5 * 60 * 1000),
    },
  });

  const existingEta = await prisma.etaPrediction.findFirst({ where: { shipmentId: ship1.id } });
  if (!existingEta) {
    await prisma.etaPrediction.create({
      data: {
        shipmentId: ship1.id,
        vehicleId: veh1.id,
        predictedEta: new Date(now + 58 * 60 * 1000),
        remainingDistanceKm: 74.8,
        estimatedSpeedKmh: 78,
        delayMinutes: 0,
        isDelayed: false,
        modelVersion: 'haversine-speed-v1',
        assumptionsJson: { trafficModel: 'synthetic-baseline', dwellMinutesPerStop: 10 },
      },
    });
  }

  // 9. Warehouse Operation & Notifications
  const existingWhOp = await prisma.warehouseOperation.findFirst({ where: { referenceCode: 'LOAD-2026-02' } });
  if (!existingWhOp) {
    await prisma.warehouseOperation.create({
      data: {
        warehouseId: whChicago.id,
        shipmentId: ship2.id,
        operatorId: warehouseUser.id,
        operationType: WarehouseOperationType.LOADING,
        dockDoor: 'DOCK-04',
        referenceCode: 'LOAD-2026-02',
        notes: 'Staged for urgent dispatch',
      },
    });
  }

  const existingNotifCount = await prisma.notification.count();
  if (existingNotifCount === 0) {
    await prisma.notification.createMany({
      data: [
        {
          userId: dispatcherUser.id,
          title: 'Shipment RS-2026-0002 Ready for Dispatch',
          message: 'Urgent shipment RS-2026-0002 has been staged at Chicago Central Hub Dock-04.',
        },
        {
          userId: customerUser.id,
          title: 'Shipment RS-2026-0001 In Transit',
          message: 'Your shipment RS-2026-0001 is on route to Milwaukee with an ETA in ~58 minutes.',
        },
        {
          userId: adminUser.id,
          title: 'Vehicle RS-TRK-309 In Maintenance',
          message: 'Volvo VNL 760 scheduled for 100,000 km preventive brake inspection.',
        },
      ],
    });
  }

  console.log('RouteSphere database seeded successfully.');
  console.log('Demo accounts (password: Password123!):');
  console.log('  Admin:      admin@routesphere.local');
  console.log('  Dispatcher: dispatcher@routesphere.local');
  console.log('  Driver 1:   driver1@routesphere.local');
  console.log('  Warehouse:  warehouse@routesphere.local');
  console.log('  Customer:   customer@routesphere.local');
  void ship3;
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
