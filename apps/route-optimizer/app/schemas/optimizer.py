from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field


class GeoPoint(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    address: Optional[str] = None


class RouteStopInput(BaseModel):
    stop_id: str = Field(..., min_length=1)
    shipment_id: str = Field(..., min_length=1)
    stop_type: Literal["PICKUP", "WAYPOINT", "DELIVERY"] = "DELIVERY"
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    address: Optional[str] = None
    weight_kg: float = Field(default=0.0, ge=0)
    volume_m3: float = Field(default=0.0, ge=0)
    window_start: Optional[datetime] = None
    window_end: Optional[datetime] = None
    service_minutes: int = Field(default=10, ge=0, le=240)
    paired_pickup_stop_id: Optional[str] = None


class RouteOptimizeRequest(BaseModel):
    vehicle_id: str
    driver_id: Optional[str] = None
    vehicle_available: bool = True
    driver_available: bool = True
    vehicle_capacity_kg: float = Field(..., gt=0)
    vehicle_capacity_m3: float = Field(..., gt=0)
    max_distance_km: float = Field(default=500.0, gt=0)
    average_speed_kmh: float = Field(default=60.0, gt=5, le=150)
    departure_time: Optional[datetime] = None
    origin: GeoPoint
    stops: list[RouteStopInput] = Field(..., min_length=1)


class OptimizedStopOutput(BaseModel):
    sequence_order: int
    stop_id: str
    shipment_id: str
    stop_type: str
    lat: float
    lng: float
    address: Optional[str] = None
    distance_from_prev_km: float
    cumulative_distance_km: float
    estimated_arrival_at: datetime
    estimated_departure_at: datetime
    window_respected: bool


class ConstraintViolation(BaseModel):
    stop_id: Optional[str] = None
    code: str
    message: str


class RouteOptimizeResponse(BaseModel):
    vehicle_id: str
    driver_id: Optional[str]
    feasible: bool
    optimized_stops: list[OptimizedStopOutput]
    infeasible_stops: list[str]
    constraint_violations: list[ConstraintViolation]
    total_distance_km: float
    estimated_duration_minutes: int
    total_weight_kg: float
    total_volume_m3: float
    weight_utilization_pct: float
    volume_utilization_pct: float
    algorithm_metadata: dict
