from datetime import datetime, timedelta, timezone
import math
from typing import Optional

from app.core.config import settings
from app.repositories.tracking_repo import (
    GpsEventRecord,
    LatestLocationRecord,
    TrackingRepository,
)
from app.schemas.tracking import GpsIngestRequest, GpsIngestResponse


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    earth_radius_km = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    return 2 * earth_radius_km * math.asin(min(1.0, math.sqrt(a)))


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class GpsProcessor:
    def __init__(self, repo: TrackingRepository) -> None:
        self.repo = repo

    def ingest(self, payload: GpsIngestRequest) -> GpsIngestResponse:
        now = datetime.now(timezone.utc)
        recorded_at = ensure_utc(payload.recorded_at)
        received_at = ensure_utc(payload.received_at) if payload.received_at else now

        # 1. Idempotent deduplication by event_id
        existing = self.repo.get_event_by_id(payload.event_id)
        if existing is not None:
            latest = self.repo.get_latest_location(payload.vehicle_id)
            return GpsIngestResponse(
                event_id=payload.event_id,
                vehicle_id=payload.vehicle_id,
                accepted=existing.is_valid,
                deduplicated=True,
                projection_updated=False,
                stale_projection_skipped=existing.stale_projection_skipped,
                is_stale=(received_at - ensure_utc(existing.recorded_at)).total_seconds()
                > settings.stale_threshold_seconds,
                validation_flags=existing.validation_flags,
                reason="Duplicate event_id ignored idempotently",
                latest_location=self._serialize_latest(latest),
            )

        # 2. Structural & domain validation
        flags: list[str] = []
        if not (-90.0 <= payload.lat <= 90.0) or math.isnan(payload.lat):
            flags.append("INVALID_LATITUDE")
        if not (-180.0 <= payload.lng <= 180.0) or math.isnan(payload.lng):
            flags.append("INVALID_LONGITUDE")
        if payload.speed_kmh is not None and (payload.speed_kmh < 0 or payload.speed_kmh > 300):
            flags.append("INVALID_SPEED")
        if payload.heading is not None and not (0.0 <= payload.heading <= 360.0):
            flags.append("INVALID_HEADING")
        if payload.accuracy_m is not None and payload.accuracy_m < 0:
            flags.append("INVALID_ACCURACY")
        if recorded_at > now + timedelta(minutes=5):
            flags.append("FUTURE_TIMESTAMP")

        is_stale = (received_at - recorded_at).total_seconds() > settings.stale_threshold_seconds
        if is_stale:
            flags.append("STALE_EVENT")

        # 3. Unrealistic coordinate jump detection against closest prior event
        if "INVALID_LATITUDE" not in flags and "INVALID_LONGITUDE" not in flags:
            history = self.repo.get_vehicle_history(payload.vehicle_id, limit=20)
            prior: Optional[GpsEventRecord] = None
            for evt in history:
                if evt.is_valid and ensure_utc(evt.recorded_at) <= recorded_at:
                    prior = evt
                    break
            if prior is not None:
                dist_km = haversine_km(prior.lat, prior.lng, payload.lat, payload.lng)
                dt_seconds = (recorded_at - ensure_utc(prior.recorded_at)).total_seconds()
                if dt_seconds > 0:
                    implied_speed_kmh = dist_km / (dt_seconds / 3600.0)
                    if implied_speed_kmh > settings.max_implied_speed_kmh or (
                        dt_seconds < 30 and dist_km > settings.max_instant_jump_km
                    ):
                        flags.append("UNREALISTIC_JUMP")
                elif dt_seconds == 0 and dist_km > 1.0:
                    flags.append("UNREALISTIC_JUMP")

        blocking_flags = {
            "INVALID_LATITUDE",
            "INVALID_LONGITUDE",
            "INVALID_SPEED",
            "INVALID_HEADING",
            "INVALID_ACCURACY",
            "FUTURE_TIMESTAMP",
            "UNREALISTIC_JUMP",
        }
        is_valid = not any(f in blocking_flags for f in flags)

        # 4. Determine latest projection update policy (only if valid & newer than current latest)
        current_latest = self.repo.get_latest_location(payload.vehicle_id)
        projection_updated = False
        stale_projection_skipped = False

        if is_valid:
            if current_latest is None:
                projection_updated = True
            else:
                cur_rec = ensure_utc(current_latest.recorded_at)
                if recorded_at > cur_rec or (
                    recorded_at == cur_rec and payload.event_id > current_latest.last_event_id
                ):
                    projection_updated = True
                else:
                    stale_projection_skipped = True
                    flags.append("OUT_OF_ORDER_OLDER_THAN_LATEST")

        record = GpsEventRecord(
            event_id=payload.event_id,
            vehicle_id=payload.vehicle_id,
            driver_id=payload.driver_id,
            lat=payload.lat,
            lng=payload.lng,
            speed_kmh=payload.speed_kmh,
            heading=payload.heading,
            accuracy_m=payload.accuracy_m,
            recorded_at=recorded_at,
            received_at=received_at,
            source=payload.source,
            is_valid=is_valid,
            stale_projection_skipped=stale_projection_skipped,
            validation_flags=flags,
        )
        self.repo.save_event(record)

        if projection_updated:
            new_latest = LatestLocationRecord(
                vehicle_id=payload.vehicle_id,
                last_event_id=payload.event_id,
                lat=payload.lat,
                lng=payload.lng,
                speed_kmh=payload.speed_kmh,
                heading=payload.heading,
                accuracy_m=payload.accuracy_m,
                recorded_at=recorded_at,
                received_at=received_at,
            )
            self.repo.upsert_latest_location(new_latest)
            current_latest = new_latest

        reason = None
        if not is_valid:
            reason = f"Rejected invalid GPS telemetry: {', '.join(flags)}"
        elif stale_projection_skipped:
            reason = "Historical event preserved; latest projection retained newer position"

        return GpsIngestResponse(
            event_id=payload.event_id,
            vehicle_id=payload.vehicle_id,
            accepted=is_valid,
            deduplicated=False,
            projection_updated=projection_updated,
            stale_projection_skipped=stale_projection_skipped,
            is_stale=is_stale,
            validation_flags=flags,
            reason=reason,
            latest_location=self._serialize_latest(current_latest),
        )

    @staticmethod
    def _serialize_latest(latest: Optional[LatestLocationRecord]) -> Optional[dict]:
        if latest is None:
            return None
        return {
            "vehicle_id": latest.vehicle_id,
            "last_event_id": latest.last_event_id,
            "lat": latest.lat,
            "lng": latest.lng,
            "speed_kmh": latest.speed_kmh,
            "heading": latest.heading,
            "accuracy_m": latest.accuracy_m,
            "recorded_at": ensure_utc(latest.recorded_at).isoformat(),
            "received_at": ensure_utc(latest.received_at).isoformat(),
        }
