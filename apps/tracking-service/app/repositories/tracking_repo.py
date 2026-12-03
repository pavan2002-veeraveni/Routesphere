from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Optional, Protocol
import uuid


@dataclass
class GpsEventRecord:
    event_id: str
    vehicle_id: str
    driver_id: Optional[str]
    lat: float
    lng: float
    speed_kmh: Optional[float]
    heading: Optional[float]
    accuracy_m: Optional[float]
    recorded_at: datetime
    received_at: datetime
    source: str
    is_valid: bool
    stale_projection_skipped: bool
    validation_flags: list[str] = field(default_factory=list)


@dataclass
class LatestLocationRecord:
    vehicle_id: str
    last_event_id: str
    lat: float
    lng: float
    speed_kmh: Optional[float]
    heading: Optional[float]
    accuracy_m: Optional[float]
    recorded_at: datetime
    received_at: datetime


class TrackingRepository(Protocol):
    def get_event_by_id(self, event_id: str) -> Optional[GpsEventRecord]: ...
    def save_event(self, record: GpsEventRecord) -> None: ...
    def get_latest_location(self, vehicle_id: str) -> Optional[LatestLocationRecord]: ...
    def upsert_latest_location(self, record: LatestLocationRecord) -> None: ...
    def get_vehicle_history(self, vehicle_id: str, limit: int = 100) -> list[GpsEventRecord]: ...
    def get_all_latest_locations(self) -> list[LatestLocationRecord]: ...
    def count_events(self) -> tuple[int, int]: ...


class InMemoryTrackingRepository:
    """Thread-safe / deterministic repository used for unit tests and local fallback."""

    def __init__(self) -> None:
        self._events_by_id: dict[str, GpsEventRecord] = {}
        self._events_by_vehicle: dict[str, list[GpsEventRecord]] = {}
        self._latest_by_vehicle: dict[str, LatestLocationRecord] = {}

    def get_event_by_id(self, event_id: str) -> Optional[GpsEventRecord]:
        return self._events_by_id.get(event_id)

    def save_event(self, record: GpsEventRecord) -> None:
        self._events_by_id[record.event_id] = record
        self._events_by_vehicle.setdefault(record.vehicle_id, []).append(record)

    def get_latest_location(self, vehicle_id: str) -> Optional[LatestLocationRecord]:
        return self._latest_by_vehicle.get(vehicle_id)

    def upsert_latest_location(self, record: LatestLocationRecord) -> None:
        self._latest_by_vehicle[record.vehicle_id] = record

    def get_vehicle_history(self, vehicle_id: str, limit: int = 100) -> list[GpsEventRecord]:
        events = list(self._events_by_vehicle.get(vehicle_id, []))
        events.sort(key=lambda e: e.recorded_at, reverse=True)
        return events[:limit]

    def get_all_latest_locations(self) -> list[LatestLocationRecord]:
        return list(self._latest_by_vehicle.values())

    def count_events(self) -> tuple[int, int]:
        total = len(self._events_by_id)
        invalid = sum(1 for e in self._events_by_id.values() if not e.is_valid)
        return total, invalid


class PostgresTrackingRepository:
    """PostgreSQL-backed repository reading/writing Express Prisma tables directly."""

    def __init__(self, database_url: str) -> None:
        import importlib.util
        from sqlalchemy import create_engine, text

        driver = "psycopg" if importlib.util.find_spec("psycopg") else "psycopg2"
        if database_url.startswith("postgresql://"):
            normalized_url = database_url.replace("postgresql://", f"postgresql+{driver}://", 1)
        elif database_url.startswith("postgres://"):
            normalized_url = database_url.replace("postgres://", f"postgresql+{driver}://", 1)
        else:
            normalized_url = database_url

        from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

        parsed = urlsplit(normalized_url)
        filtered_query = [
            (k, v)
            for k, v in parse_qsl(parsed.query, keep_blank_values=True)
            if k.lower() not in {"schema", "pgbouncer", "connection_limit"}
        ]
        normalized_url = urlunsplit(
            (parsed.scheme, parsed.netloc, parsed.path, urlencode(filtered_query), parsed.fragment)
        )
        self._engine = create_engine(
            normalized_url,
            pool_pre_ping=True,
            connect_args={"options": "-c timezone=UTC"},
        )
        self._text = text
        # Verify connectivity eagerly at startup
        with self._engine.connect() as conn:
            conn.execute(self._text("SET TIME ZONE 'UTC'"))
            conn.execute(self._text("SELECT 1"))

    @staticmethod
    def _to_naive_utc(dt: datetime) -> datetime:
        from datetime import timezone as tz
        if dt.tzinfo is None:
            return dt
        return dt.astimezone(tz.utc).replace(tzinfo=None)

    @staticmethod
    def _from_naive_utc(dt: datetime) -> datetime:
        from datetime import timezone as tz
        if dt.tzinfo is None:
            return dt.replace(tzinfo=tz.utc)
        return dt.astimezone(tz.utc)

    def get_event_by_id(self, event_id: str) -> Optional[GpsEventRecord]:
        with self._engine.connect() as conn:
            row = conn.execute(
                self._text(
                    'SELECT "eventId", "vehicleId"::text, "driverId"::text, lat, lng, "speedKmh", heading, "accuracyM", '
                    '"recordedAt", "receivedAt", source, "isValid", "staleProjectionSkip", "validationFlagsJson" '
                    'FROM gps_events WHERE "eventId" = :event_id'
                ),
                {"event_id": event_id},
            ).fetchone()
            if not row:
                return None
            return GpsEventRecord(
                event_id=row[0],
                vehicle_id=row[1],
                driver_id=row[2],
                lat=row[3],
                lng=row[4],
                speed_kmh=row[5],
                heading=row[6],
                accuracy_m=row[7],
                recorded_at=self._from_naive_utc(row[8]),
                received_at=self._from_naive_utc(row[9]),
                source=row[10],
                is_valid=row[11],
                stale_projection_skipped=row[12],
                validation_flags=row[13] or [],
            )

    def save_event(self, record: GpsEventRecord) -> None:
        import json

        with self._engine.begin() as conn:
            conn.execute(
                self._text(
                    'INSERT INTO gps_events (id, "eventId", "vehicleId", "driverId", lat, lng, "speedKmh", heading, "accuracyM", '
                    '"recordedAt", "receivedAt", source, "isValid", "staleProjectionSkip", "validationFlagsJson") '
                    "VALUES (:id, :event_id, CAST(:vehicle_id AS uuid), CAST(:driver_id AS uuid), :lat, :lng, :speed_kmh, :heading, :accuracy_m, "
                    ":recorded_at, :received_at, :source, :is_valid, :stale_skip, CAST(:flags AS jsonb)) "
                    'ON CONFLICT ("eventId") DO NOTHING'
                ),
                {
                    "id": str(uuid.uuid4()),
                    "event_id": record.event_id,
                    "vehicle_id": record.vehicle_id,
                    "driver_id": record.driver_id,
                    "lat": record.lat,
                    "lng": record.lng,
                    "speed_kmh": record.speed_kmh,
                    "heading": record.heading,
                    "accuracy_m": record.accuracy_m,
                    "recorded_at": self._to_naive_utc(record.recorded_at),
                    "received_at": self._to_naive_utc(record.received_at),
                    "source": record.source,
                    "is_valid": record.is_valid,
                    "stale_skip": record.stale_projection_skipped,
                    "flags": json.dumps(record.validation_flags),
                },
            )

    def get_latest_location(self, vehicle_id: str) -> Optional[LatestLocationRecord]:
        with self._engine.connect() as conn:
            row = conn.execute(
                self._text(
                    'SELECT "vehicleId"::text, "lastEventId", lat, lng, "speedKmh", heading, "accuracyM", "recordedAt", "receivedAt" '
                    'FROM vehicle_latest_locations WHERE "vehicleId" = CAST(:vehicle_id AS uuid)'
                ),
                {"vehicle_id": vehicle_id},
            ).fetchone()
            if not row:
                return None
            return LatestLocationRecord(
                vehicle_id=row[0],
                last_event_id=row[1],
                lat=row[2],
                lng=row[3],
                speed_kmh=row[4],
                heading=row[5],
                accuracy_m=row[6],
                recorded_at=self._from_naive_utc(row[7]),
                received_at=self._from_naive_utc(row[8]),
            )

    def upsert_latest_location(self, record: LatestLocationRecord) -> None:
        with self._engine.begin() as conn:
            conn.execute(
                self._text(
                    'INSERT INTO vehicle_latest_locations ("vehicleId", "lastEventId", lat, lng, "speedKmh", heading, "accuracyM", "recordedAt", "receivedAt", "updatedAt") '
                    'VALUES (CAST(:vehicle_id AS uuid), :last_event_id, :lat, :lng, :speed_kmh, :heading, :accuracy_m, :recorded_at, :received_at, NOW()) '
                    'ON CONFLICT ("vehicleId") DO UPDATE SET '
                    '"lastEventId" = EXCLUDED."lastEventId", lat = EXCLUDED.lat, lng = EXCLUDED.lng, '
                    '"speedKmh" = EXCLUDED."speedKmh", heading = EXCLUDED.heading, "accuracyM" = EXCLUDED."accuracyM", '
                    '"recordedAt" = EXCLUDED."recordedAt", "receivedAt" = EXCLUDED."receivedAt", "updatedAt" = NOW() '
                    'WHERE vehicle_latest_locations."recordedAt" < EXCLUDED."recordedAt" '
                    'OR (vehicle_latest_locations."recordedAt" = EXCLUDED."recordedAt" AND vehicle_latest_locations."lastEventId" < EXCLUDED."lastEventId")'
                ),
                {
                    "vehicle_id": record.vehicle_id,
                    "last_event_id": record.last_event_id,
                    "lat": record.lat,
                    "lng": record.lng,
                    "speed_kmh": record.speed_kmh,
                    "heading": record.heading,
                    "accuracy_m": record.accuracy_m,
                    "recorded_at": self._to_naive_utc(record.recorded_at),
                    "received_at": self._to_naive_utc(record.received_at),
                },
            )

    def get_vehicle_history(self, vehicle_id: str, limit: int = 100) -> list[GpsEventRecord]:
        with self._engine.connect() as conn:
            rows = conn.execute(
                self._text(
                    'SELECT "eventId", "vehicleId"::text, "driverId"::text, lat, lng, "speedKmh", heading, "accuracyM", '
                    '"recordedAt", "receivedAt", source, "isValid", "staleProjectionSkip", "validationFlagsJson" '
                    'FROM gps_events WHERE "vehicleId" = CAST(:vehicle_id AS uuid) '
                    'ORDER BY "recordedAt" DESC LIMIT :lim'
                ),
                {"vehicle_id": vehicle_id, "lim": limit},
            ).fetchall()
            return [
                GpsEventRecord(
                    event_id=r[0],
                    vehicle_id=r[1],
                    driver_id=r[2],
                    lat=r[3],
                    lng=r[4],
                    speed_kmh=r[5],
                    heading=r[6],
                    accuracy_m=r[7],
                    recorded_at=self._from_naive_utc(r[8]),
                    received_at=self._from_naive_utc(r[9]),
                    source=r[10],
                    is_valid=r[11],
                    stale_projection_skipped=r[12],
                    validation_flags=r[13] or [],
                )
                for r in rows
            ]

    def get_all_latest_locations(self) -> list[LatestLocationRecord]:
        with self._engine.connect() as conn:
            rows = conn.execute(
                self._text(
                    'SELECT "vehicleId"::text, "lastEventId", lat, lng, "speedKmh", heading, "accuracyM", "recordedAt", "receivedAt" '
                    "FROM vehicle_latest_locations"
                )
            ).fetchall()
            return [
                LatestLocationRecord(
                    vehicle_id=r[0],
                    last_event_id=r[1],
                    lat=r[2],
                    lng=r[3],
                    speed_kmh=r[4],
                    heading=r[5],
                    accuracy_m=r[6],
                    recorded_at=self._from_naive_utc(r[7]),
                    received_at=self._from_naive_utc(r[8]),
                )
                for r in rows
            ]

    def count_events(self) -> tuple[int, int]:
        with self._engine.connect() as conn:
            row = conn.execute(
                self._text('SELECT COUNT(*), SUM(CASE WHEN NOT "isValid" THEN 1 ELSE 0 END) FROM gps_events')
            ).fetchone()
            return int(row[0] or 0), int(row[1] or 0)
