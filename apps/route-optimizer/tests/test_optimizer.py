from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_and_feasible_route_optimization():
    now = datetime.now(timezone.utc)
    res = client.post(
        "/internal/v1/routes/optimize",
        json={
            "vehicle_id": "veh-1",
            "driver_id": "drv-1",
            "vehicle_available": True,
            "driver_available": True,
            "vehicle_capacity_kg": 2000,
            "vehicle_capacity_m3": 15,
            "max_distance_km": 400,
            "average_speed_kmh": 65,
            "departure_time": now.isoformat(),
            "origin": {"lat": 41.8868, "lng": -87.6572, "address": "Chicago Hub"},
            "stops": [
                {
                    "stop_id": "stop-far",
                    "shipment_id": "ship-1",
                    "stop_type": "DELIVERY",
                    "lat": 42.3601,
                    "lng": -87.8406,
                    "weight_kg": 300,
                    "volume_m3": 2.0,
                    "window_end": (now + timedelta(hours=5)).isoformat(),
                },
                {
                    "stop_id": "stop-near",
                    "shipment_id": "ship-2",
                    "stop_type": "DELIVERY",
                    "lat": 41.9103,
                    "lng": -87.6775,
                    "weight_kg": 250,
                    "volume_m3": 1.5,
                    "window_end": (now + timedelta(hours=4)).isoformat(),
                },
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["feasible"] is True
    assert body["optimized_stops"][0]["stop_id"] == "stop-near"
    assert body["optimized_stops"][1]["stop_id"] == "stop-far"
    assert body["total_distance_km"] > 0
    assert "limitations" in body["algorithm_metadata"]


def test_capacity_exceeded_reports_violation_without_silently_dropping():
    res = client.post(
        "/internal/v1/routes/optimize",
        json={
            "vehicle_id": "veh-small",
            "vehicle_capacity_kg": 500,
            "vehicle_capacity_m3": 5,
            "max_distance_km": 400,
            "origin": {"lat": 41.8868, "lng": -87.6572},
            "stops": [
                {
                    "stop_id": "stop-heavy",
                    "shipment_id": "ship-heavy",
                    "stop_type": "DELIVERY",
                    "lat": 41.95,
                    "lng": -87.7,
                    "weight_kg": 750,
                    "volume_m3": 3.0,
                }
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["feasible"] is False
    codes = [v["code"] for v in body["constraint_violations"]]
    assert "WEIGHT_CAPACITY_EXCEEDED" in codes
    assert len(body["optimized_stops"]) == 1


def test_pickup_before_delivery_precedence_and_time_window_violation():
    now = datetime.now(timezone.utc)
    res = client.post(
        "/internal/v1/routes/optimize",
        json={
            "vehicle_id": "veh-1",
            "vehicle_capacity_kg": 2000,
            "vehicle_capacity_m3": 15,
            "max_distance_km": 500,
            "departure_time": now.isoformat(),
            "origin": {"lat": 41.8868, "lng": -87.6572},
            "stops": [
                {
                    "stop_id": "deliv-1",
                    "shipment_id": "ship-1",
                    "stop_type": "DELIVERY",
                    "lat": 41.89,
                    "lng": -87.66,
                    "weight_kg": 100,
                    "volume_m3": 1.0,
                    "paired_pickup_stop_id": "pick-1",
                    "window_end": (now + timedelta(minutes=1)).isoformat(),
                },
                {
                    "stop_id": "pick-1",
                    "shipment_id": "ship-1",
                    "stop_type": "PICKUP",
                    "lat": 42.10,
                    "lng": -87.80,
                    "weight_kg": 100,
                    "volume_m3": 1.0,
                },
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["optimized_stops"][0]["stop_id"] == "pick-1"
    assert body["optimized_stops"][1]["stop_id"] == "deliv-1"
    assert body["feasible"] is False
    assert any(v["code"] == "TIME_WINDOW_VIOLATION" for v in body["constraint_violations"])


def test_50_stop_route_optimization_benchmark_and_correctness():
    now = datetime.now(timezone.utc)
    stops = [
        {
            "stop_id": f"bench-stop-{i}",
            "shipment_id": f"bench-ship-{i}",
            "stop_type": "DELIVERY",
            "lat": 41.88 + ((i * 7) % 15) * 0.01,
            "lng": -87.65 - ((i * 11) % 15) * 0.01,
            "weight_kg": 25.0,
            "volume_m3": 0.2,
            "service_minutes": 5,
        }
        for i in range(50)
    ]
    res = client.post(
        "/internal/v1/routes/optimize",
        json={
            "vehicle_id": "veh-bench",
            "vehicle_capacity_kg": 5000,
            "vehicle_capacity_m3": 30,
            "max_distance_km": 1500,
            "average_speed_kmh": 60,
            "departure_time": now.isoformat(),
            "origin": {"lat": 41.8868, "lng": -87.6572},
            "stops": stops,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["feasible"] is True
    assert len(body["optimized_stops"]) == 50
    assert body["algorithm_metadata"]["compute_time_ms"] < 500.0
