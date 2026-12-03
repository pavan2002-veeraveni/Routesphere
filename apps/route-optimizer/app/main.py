from fastapi import FastAPI
from app.algorithms.vrp_solver import optimize_route
from app.schemas.optimizer import RouteOptimizeRequest, RouteOptimizeResponse

app = FastAPI(
    title="RouteSphere Route Optimization Service",
    version="1.0.0",
    description="Capacitated, time-windowed, precedence-aware route sequencing microservice.",
)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "route-optimizer"}


@app.get("/ready")
def ready() -> dict:
    return {"status": "ready"}


@app.post("/internal/v1/routes/optimize", response_model=RouteOptimizeResponse)
def optimize(payload: RouteOptimizeRequest) -> RouteOptimizeResponse:
    return optimize_route(payload)
