from datetime import datetime, timedelta, timezone
import uuid

from app.schemas.tracking import GpsIngestRequest, SimulatorRequest
from app.services.gps_processor import GpsProcessor


def run_gps_simulation(processor: GpsProcessor, req: SimulatorRequest) -> dict:
    now = datetime.now(timezone.utc)
    events: list[GpsIngestRequest] = []

    for i in range(req.steps):
        frac = i / max(req.steps - 1, 1)
        lat = req.start_lat + (req.end_lat - req.start_lat) * frac
        lng = req.start_lng + (req.end_lng - req.start_lng) * frac
        ts = now - timedelta(minutes=(req.steps - i) * 2)
        events.append(
            GpsIngestRequest(
                event_id=f"sim-{req.scenario}-{uuid.uuid4().hex[:10]}-{i}",
                vehicle_id=req.vehicle_id,
                driver_id=req.driver_id,
                lat=round(lat, 6),
                lng=round(lng, 6),
                recorded_at=ts,
                received_at=now,
                speed_kmh=72.0,
                heading=350.0,
                accuracy_m=5.0,
                source=f"gps-simulator:{req.scenario}",
            )
        )

    if req.scenario == "duplicate" and events:
        events.append(events[-1].model_copy())
    elif req.scenario == "out_of_order" and len(events) >= 3:
        # Send newest first, then older event afterward
        events = [events[-1], events[0], events[1]]
    elif req.scenario == "delayed" and events:
        events[-1] = events[-1].model_copy(
            update={"recorded_at": now - timedelta(minutes=25), "received_at": now}
        )
    elif req.scenario == "invalid":
        events.append(
            GpsIngestRequest(
                event_id=f"sim-invalid-{uuid.uuid4().hex[:8]}",
                vehicle_id=req.vehicle_id,
                lat=142.5,
                lng=-87.6,
                recorded_at=now,
                source="gps-simulator:invalid",
            )
        )
    elif req.scenario == "dropout" and len(events) >= 3:
        # Omit middle events simulating tunnel/network dropout
        events = [events[0], events[-1]]

    results = [processor.ingest(evt).model_dump(mode="json") for evt in events]
    return {
        "scenario": req.scenario,
        "vehicle_id": req.vehicle_id,
        "events_submitted": len(events),
        "results": results,
    }
