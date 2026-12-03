import { ALLOWED_SHIPMENT_TRANSITIONS, ShipmentStatus } from '@routesphere/shared-types';
import { ConflictError } from '../../shared/errors';

export function isValidShipmentTransition(fromStatus: ShipmentStatus, toStatus: ShipmentStatus): boolean {
  if (fromStatus === toStatus) return false;
  return ALLOWED_SHIPMENT_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

export function assertValidShipmentTransition(fromStatus: ShipmentStatus, toStatus: ShipmentStatus): void {
  if (!isValidShipmentTransition(fromStatus, toStatus)) {
    throw new ConflictError(
      `Illegal shipment status transition from ${fromStatus} to ${toStatus}`,
      { fromStatus, toStatus, allowedNext: ALLOWED_SHIPMENT_TRANSITIONS[fromStatus] ?? [] }
    );
  }
}
