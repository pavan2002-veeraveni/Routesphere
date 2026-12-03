from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class GpsIngestRequest(BaseModel):
    event_id: str = Field(..., min_length=4, max_length=128)
    vehicle_id: str = Field(..., min_length=1, max_length=64)
    driver_id: Optional[str] = Field(default=None, max_length=64)
    lat: float
    lng: float
    recorded_at: datetime
    received_at: Optional[datetime] = None
    speed_kmh: Optional[float] = None
    heading: Optional[float] = None
    accuracy_m: Optional[float] = None
    source: str = Field(default="gps-device", min_length=2, max_length=64)


class GpsIngestResponse(BaseModel):
    event_id: str
    vehicle_id: str
    accepted: bool
    deduplicated: bool
    projection_updated: bool
    stale_projection_skipped: bool
    is_stale: bool
    validation_flags: list[str]
    reason: Optional[str] = None
    latest_location: Optional[dict[str, Any]] = None


class LatestLocationResponse(BaseModel):
    vehicle_id: str
    last_event_id: str
    lat: float
    lng: float
    speed_kmh: Optional[float]
    heading: Optional[float]
    accuracy_m: Optional[float]
    recorded_at: datetime
    received_at: datetime
    is_stale: bool


class EtaStopInput(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    service_minutes: int = Field(default=10, ge=0, le=240)
    window_end: Optional[datetime] = None


class EtaCalculateRequest(BaseModel):
    shipment_id: str
    vehicle_id: Optional[str] = None
    current_lat: float = Field(..., ge=-90, le=90)
    current_lng: float = Field(..., ge=-180, le=180)
    current_speed_kmh: Optional[float] = Field(default=None, ge=0, le=250)
    remaining_stops: list[EtaStopInput] = Field(..., min_length=1)
    scheduled_delivery_at: Optional[datetime] = None
    delay_factor: float = Field(default=1.0, ge=0.5, le=3.0)
    departure_time: Optional[datetime] = None


class EtaCalculateResponse(BaseModel):
    shipment_id: str
    vehicle_id: Optional[str]
    predicted_eta: datetime
    remaining_distance_km: float
    estimated_speed_kmh: float
    estimated_travel_minutes: int
    dwell_minutes: int
    delay_minutes: int
    is_delayed: bool
    model_version: str
    assumptions: dict[str, Any]
    limitations: list[str]


class SimulatorRequest(BaseModel):
    vehicle_id: str
    driver_id: Optional[str] = None
    scenario: Literal["normal", "delayed", "duplicate", "out_of_order", "invalid", "dropout"] = "normal"
    start_lat: float = 41.8868
    start_lng: float = -87.6572
    end_lat: float = 43.0306
    end_lng: float = -87.9056
    steps: int = Field(default=5, ge=2, le=25)
