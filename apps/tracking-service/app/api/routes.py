from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Query

from app.core.config import settings
from app.repositories.tracking_repo import TrackingRepository
from app.schemas.tracking import (
    EtaCalculateRequest,
    EtaCalculateResponse,
    GpsIngestRequest,
    GpsIngestResponse,
    LatestLocationResponse,
    SimulatorRequest,
)
from app.services.eta_engine import calculate_eta
from app.services.gps_processor import GpsProcessor, ensure_utc
from app.services.simulator import run_gps_simulation


def create_tracking_router(repo: TrackingRepository) -> APIRouter:
    router = APIRouter(prefix="/internal/v1", tags=["tracking"])
    processor = GpsProcessor(repo)

    @router.post("/tracking/ingest", response_model=GpsIngestResponse)
    def ingest_gps(payload: GpsIngestRequest) -> GpsIngestResponse:
        return processor.ingest(payload)

    @router.get("/tracking/vehicles/{vehicle_id}/latest", response_model=LatestLocationResponse)
    def get_latest_location(vehicle_id: str) -> LatestLocationResponse:
        latest = repo.get_latest_location(vehicle_id)
        if not latest:
            raise HTTPException(status_code=404, detail="No location recorded for vehicle")
        now = datetime.now(timezone.utc)
        age = (now - ensure_utc(latest.recorded_at)).total_seconds()
        return LatestLocationResponse(
            vehicle_id=latest.vehicle_id,
            last_event_id=latest.last_event_id,
            lat=latest.lat,
            lng=latest.lng,
            speed_kmh=latest.speed_kmh,
            heading=latest.heading,
            accuracy_m=latest.accuracy_m,
            recorded_at=latest.recorded_at,
            received_at=latest.received_at,
            is_stale=age > settings.stale_threshold_seconds,
        )

    @router.get("/tracking/vehicles/{vehicle_id}/history")
    def get_vehicle_history(
        vehicle_id: str, limit: int = Query(default=50, ge=1, le=500)
    ) -> dict:
        events = repo.get_vehicle_history(vehicle_id, limit=limit)
        return {
            "vehicle_id": vehicle_id,
            "count": len(events),
            "events": [
                {
                    "event_id": e.event_id,
                    "vehicle_id": e.vehicle_id,
                    "driver_id": e.driver_id,
                    "lat": e.lat,
                    "lng": e.lng,
                    "speed_kmh": e.speed_kmh,
                    "heading": e.heading,
                    "accuracy_m": e.accuracy_m,
                    "recorded_at": ensure_utc(e.recorded_at).isoformat(),
                    "received_at": ensure_utc(e.received_at).isoformat(),
                    "source": e.source,
                    "is_valid": e.is_valid,
                    "stale_projection_skipped": e.stale_projection_skipped,
                    "validation_flags": e.validation_flags,
                }
                for e in events
            ],
        }

    @router.get("/tracking/shipments/{shipment_id}")
    def get_shipment_tracking(shipment_id: str) -> dict:
        if hasattr(repo, "get_shipment_tracking"):
            data = repo.get_shipment_tracking(shipment_id)
            if data is not None:
                return data
        return {"shipment_id": shipment_id, "latest_location": None, "events": []}

    @router.post("/eta/calculate", response_model=EtaCalculateResponse)
    def compute_eta(payload: EtaCalculateRequest) -> EtaCalculateResponse:
        return calculate_eta(payload)

    @router.get("/fleet/summary")
    def fleet_summary() -> dict:
        latest_all = repo.get_all_latest_locations()
        total_events, invalid_events = repo.count_events()
        now = datetime.now(timezone.utc)
        stale_vehicles = [
            loc.vehicle_id
            for loc in latest_all
            if (now - ensure_utc(loc.recorded_at)).total_seconds() > settings.stale_threshold_seconds
        ]
        avg_speed = (
            round(
                sum(loc.speed_kmh for loc in latest_all if loc.speed_kmh is not None)
                / max(sum(1 for loc in latest_all if loc.speed_kmh is not None), 1),
                2,
            )
            if latest_all
            else 0.0
        )
        return {
            "tracked_vehicles": len(latest_all),
            "stale_vehicles_count": len(stale_vehicles),
            "stale_vehicle_ids": stale_vehicles,
            "total_events_ingested": total_events,
            "invalid_events_count": invalid_events,
            "average_speed_kmh": avg_speed,
        }

    @router.post("/simulator/run")
    def run_simulator(req: SimulatorRequest) -> dict:
        return run_gps_simulation(processor, req)

    return router
