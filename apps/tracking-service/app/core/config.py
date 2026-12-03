import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    port: int = int(os.getenv("PORT", "8001"))
    database_url: str = os.getenv("DATABASE_URL", "")
    redis_url: str = os.getenv("REDIS_URL", "")
    max_implied_speed_kmh: float = float(os.getenv("GPS_MAX_SPEED_KMH", "220.0"))
    max_instant_jump_km: float = float(os.getenv("GPS_MAX_JUMP_KM", "50.0"))
    stale_threshold_seconds: int = int(os.getenv("GPS_STALE_THRESHOLD_SECONDS", "300"))
    road_circuity_factor: float = 1.22
    default_speed_kmh: float = 65.0


settings = Settings()
