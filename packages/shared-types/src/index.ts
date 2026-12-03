export type RoleName =
  | 'FLEET_ADMIN'
  | 'DISPATCHER'
  | 'DRIVER'
  | 'WAREHOUSE_OPERATOR'
  | 'CUSTOMER';

export type ShipmentStatus =
  | 'CREATED'
  | 'CONFIRMED'
  | 'READY_FOR_DISPATCH'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'FAILED_DELIVERY'
  | 'RETURNED';

export type ShipmentPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export type StopType = 'PICKUP' | 'WAYPOINT' | 'DELIVERY';

export type StopStatus = 'PENDING' | 'ARRIVED' | 'COMPLETED' | 'SKIPPED' | 'FAILED';

export type VehicleStatus = 'AVAILABLE' | 'IN_USE' | 'MAINTENANCE' | 'RETIRED';

export type DriverStatus = 'AVAILABLE' | 'ON_DUTY' | 'OFF_DUTY' | 'SUSPENDED';

export type DispatchStatus = 'PENDING' | 'ASSIGNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export type MaintenanceStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type WarehouseOperationType = 'INBOUND' | 'OUTBOUND' | 'LOADING' | 'UNLOADING';

export const ALLOWED_SHIPMENT_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  CREATED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['READY_FOR_DISPATCH', 'CANCELLED'],
  READY_FOR_DISPATCH: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP', 'READY_FOR_DISPATCH', 'CANCELLED'],
  PICKED_UP: ['IN_TRANSIT', 'FAILED_DELIVERY', 'CANCELLED'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY', 'FAILED_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED_DELIVERY'],
  DELIVERED: [],
  CANCELLED: [],
  FAILED_DELIVERY: ['READY_FOR_DISPATCH', 'RETURNED'],
  RETURNED: [],
};

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: RoleName;
  driverId?: string | null;
}

export interface GpsEventPayload {
  eventId: string;
  vehicleId: string;
  driverId?: string | null;
  lat: number;
  lng: number;
  recordedAt: string;
  receivedAt?: string;
  speedKmh?: number;
  heading?: number;
  accuracyM?: number;
  source: string;
}

export interface RouteOptimizeRequest {
  vehicleId: string;
  vehicleCapacityKg: number;
  vehicleCapacityM3: number;
  maxDistanceKm: number;
  origin: {
    lat: number;
    lng: number;
    address?: string;
  };
  stops: Array<{
    stopId: string;
    shipmentId: string;
    stopType: StopType;
    lat: number;
    lng: number;
    weightKg: number;
    volumeM3: number;
    windowStart?: string;
    windowEnd?: string;
    serviceMinutes?: number;
    pairedDeliveryStopId?: string;
  }>;
  averageSpeedKmh?: number;
}
