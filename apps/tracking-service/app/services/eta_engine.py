from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.schemas.tracking import EtaCalculateRequest, EtaCalculateResponse
from app.services.gps_processor import ensure_utc, haversine_km


def calculate_eta(payload: EtaCalculateRequest) -> EtaCalculateResponse:
    base_time = ensure_utc(payload.departure_time) if payload.departure_time else datetime.now(timezone.utc)

    # Compute sequential remaining road-adjusted distance across stops
    cur_lat, cur_lng = payload.current_lat, payload.current_lng
    total_distance_km = 0.0
    dwell_minutes = 0
    for stop in payload.remaining_stops:
        straight_km = haversine_km(cur_lat, cur_lng, stop.lat, stop.lng)
        total_distance_km += straight_km * settings.road_circuity_factor
        dwell_minutes += stop.service_minutes
        cur_lat, cur_lng = stop.lat, stop.lng

    # Blend reported live speed (when moving) with corridor baseline speed
    if payload.current_speed_kmh and payload.current_speed_kmh >= 10.0:
        effective_speed = round(0.6 * payload.current_speed_kmh + 0.4 * settings.default_speed_kmh, 2)
    else:
        effective_speed = settings.default_speed_kmh

    raw_travel_hours = total_distance_km / max(effective_speed, 5.0)
    estimated_travel_minutes = int(round(raw_travel_hours * 60.0 * payload.delay_factor))
    total_minutes = estimated_travel_minutes + dwell_minutes
    predicted_eta = base_time + timedelta(minutes=total_minutes)

    delay_minutes = 0
    is_delayed = False
    if payload.scheduled_delivery_at:
        scheduled = ensure_utc(payload.scheduled_delivery_at)
        diff_min = int(round((predicted_eta - scheduled).total_seconds() / 60.0))
        if diff_min > 0:
            delay_minutes = diff_min
            is_delayed = True

    return EtaCalculateResponse(
        shipment_id=payload.shipment_id,
        vehicle_id=payload.vehicle_id,
        predicted_eta=predicted_eta,
        remaining_distance_km=round(total_distance_km, 2),
        estimated_speed_kmh=effective_speed,
        estimated_travel_minutes=estimated_travel_minutes,
        dwell_minutes=dwell_minutes,
        delay_minutes=delay_minutes,
        is_delayed=is_delayed,
        model_version="haversine-speed-v1",
        assumptions={
            "road_circuity_factor": settings.road_circuity_factor,
            "baseline_speed_kmh": settings.default_speed_kmh,
            "delay_factor": payload.delay_factor,
            "stop_dwell_included": True,
        },
        limitations=[
            "Uses haversine distance multiplied by a static 1.22 road-circuity factor instead of turn-by-turn road graph routing.",
            "Does not integrate live third-party traffic feeds; delay_factor is simulated/configured.",
            "Assumes constant effective speed across remaining segments.",
        ],
    )
