from fastapi import FastAPI

from app.api.routes import create_tracking_router
from app.core.config import settings
from app.repositories.tracking_repo import (
    InMemoryTrackingRepository,
    PostgresTrackingRepository,
    TrackingRepository,
)


def build_repository() -> TrackingRepository:
    if settings.database_url:
        try:
            return PostgresTrackingRepository(settings.database_url)
        except Exception as exc:
            print(f"[tracking-service] PostgresTrackingRepository init failed ({exc}); falling back to InMemoryTrackingRepository")
            return InMemoryTrackingRepository()
    return InMemoryTrackingRepository()


def create_app(repo: TrackingRepository | None = None) -> FastAPI:
    app = FastAPI(
        title="RouteSphere Tracking & ETA Service",
        version="1.0.0",
        description="Independent FastAPI microservice for GPS validation, deduplication, projection, ETA calculation, and fleet telemetry.",
    )
    active_repo = repo or build_repository()

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "service": "tracking-service"}

    @app.get("/ready")
    def ready() -> dict:
        return {"status": "ready", "repository": type(active_repo).__name__}

    app.include_router(create_tracking_router(active_repo))
    return app


app = create_app()
