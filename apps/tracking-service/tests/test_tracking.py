from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.tracking_repo import InMemoryTrackingRepository


def make_client():
    repo = InMemoryTrackingRepository()
    app = create_app(repo=repo)
    return TestClient(app), repo


def test_health_and_ready():
    client, _ = make_client()
    assert client.get("/health").status_code == 200
    assert client.get("/ready").status_code == 200


def test_ingest_valid_and_duplicate_idempotency():
    client, _ = make_client()
    now = datetime.now(timezone.utc)
    payload = {
        "event_id": "evt-001",
        "vehicle_id": "veh-100",
        "driver_id": "drv-100",
        "lat": 41.8868,
        "lng": -87.6572,
        "recorded_at": (now - timedelta(seconds=10)).isoformat(),
        "speed_kmh": 65.0,
        "heading": 180.0,
        "accuracy_m": 5.0,
        "source": "gps-device",
    }
    res1 = client.post("/internal/v1/tracking/ingest", json=payload)
    assert res1.status_code == 200
    body1 = res1.json()
    assert body1["accepted"] is True
    assert body1["deduplicated"] is False
    assert body1["projection_updated"] is True

    # Duplicate event_id must be idempotent
    res2 = client.post("/internal/v1/tracking/ingest", json=payload)
    assert res2.status_code == 200
    body2 = res2.json()
    assert body2["deduplicated"] is True
    assert body2["projection_updated"] is False

    history = client.get("/internal/v1/tracking/vehicles/veh-100/history").json()
    assert history["count"] == 1


def test_out_of_order_gps_preserves_history_without_regressing_latest():
    client, _ = make_client()
    now = datetime.now(timezone.utc)
    newer = {
        "event_id": "evt-newer",
        "vehicle_id": "veh-200",
        "lat": 42.1000,
        "lng": -87.7000,
        "recorded_at": (now - timedelta(seconds=10)).isoformat(),
        "speed_kmh": 70.0,
        "source": "gps-device",
    }
    older = {
        "event_id": "evt-older",
        "vehicle_id": "veh-200",
        "lat": 41.9000,
        "lng": -87.6500,
        "recorded_at": (now - timedelta(seconds=120)).isoformat(),
        "speed_kmh": 60.0,
        "source": "gps-device",
    }

    assert client.post("/internal/v1/tracking/ingest", json=newer).json()["projection_updated"] is True
    res_old = client.post("/internal/v1/tracking/ingest", json=older).json()
    assert res_old["accepted"] is True
    assert res_old["projection_updated"] is False
    assert res_old["stale_projection_skipped"] is True

    latest = client.get("/internal/v1/tracking/vehicles/veh-200/latest").json()
    assert latest["last_event_id"] == "evt-newer"
    assert latest["lat"] == 42.1000

    history = client.get("/internal/v1/tracking/vehicles/veh-200/history").json()
    assert history["count"] == 2


def test_invalid_coordinates_and_unrealistic_jump_rejected():
    client, _ = make_client()
    now = datetime.now(timezone.utc)

    # Impossible coordinates
    bad_coords = {
        "event_id": "evt-bad-coords",
        "vehicle_id": "veh-300",
        "lat": 95.5,
        "lng": -200.0,
        "recorded_at": now.isoformat(),
        "source": "gps-device",
    }
    res_bad = client.post("/internal/v1/tracking/ingest", json=bad_coords).json()
    assert res_bad["accepted"] is False
    assert "INVALID_LATITUDE" in res_bad["validation_flags"]
    assert "INVALID_LONGITUDE" in res_bad["validation_flags"]

    # Teleportation / unrealistic jump (> 220 km/h)
    p1 = {
        "event_id": "evt-jump-1",
        "vehicle_id": "veh-301",
        "lat": 41.8868,
        "lng": -87.6572,
        "recorded_at": (now - timedelta(seconds=20)).isoformat(),
        "source": "gps-device",
    }
    p2 = {
        "event_id": "evt-jump-2",
        "vehicle_id": "veh-301",
        "lat": 43.0306,
        "lng": -87.9056,
        "recorded_at": (now - timedelta(seconds=10)).isoformat(),
        "source": "gps-device",
    }
    assert client.post("/internal/v1/tracking/ingest", json=p1).json()["accepted"] is True
    res_jump = client.post("/internal/v1/tracking/ingest", json=p2).json()
    assert res_jump["accepted"] is False
    assert "UNREALISTIC_JUMP" in res_jump["validation_flags"]


def test_eta_calculation_and_delay_detection():
    client, _ = make_client()
    now = datetime.now(timezone.utc)
    res = client.post(
        "/internal/v1/eta/calculate",
        json={
            "shipment_id": "ship-1",
            "vehicle_id": "veh-1",
            "current_lat": 41.8868,
            "current_lng": -87.6572,
            "current_speed_kmh": 60.0,
            "remaining_stops": [
                {"lat": 43.0306, "lng": -87.9056, "service_minutes": 15}
            ],
            "scheduled_delivery_at": (now + timedelta(minutes=30)).isoformat(),
            "departure_time": now.isoformat(),
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["remaining_distance_km"] > 100
    assert data["is_delayed"] is True
    assert data["delay_minutes"] > 0
    assert len(data["limitations"]) >= 2


def test_gps_simulator_all_scenarios():
    client, _ = make_client()
    for scenario in ["normal", "delayed", "duplicate", "out_of_order", "invalid", "dropout"]:
        res = client.post(
            "/internal/v1/simulator/run",
            json={"vehicle_id": f"veh-sim-{scenario}", "scenario": scenario, "steps": 4},
        )
        assert res.status_code == 200
        assert res.json()["scenario"] == scenario


def test_shipment_tracking_and_ingestion_performance_benchmark():
    import time

    client, _ = make_client()
    base = datetime.now(timezone.utc) - timedelta(minutes=250)
    t0 = time.perf_counter()
    for i in range(150):
        res = client.post(
            "/internal/v1/tracking/ingest",
            json={
                "event_id": f"bench-evt-{i}",
                "vehicle_id": "veh-bench",
                "lat": 41.88 + i * 0.0005,
                "lng": -87.65 - i * 0.0003,
                "recorded_at": (base + timedelta(minutes=i)).isoformat(),
                "speed_kmh": 62.0,
                "source": "benchmark",
            },
        )
        assert res.status_code == 200
        assert res.json()["accepted"] is True
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert elapsed_ms < 2500.0

    ship_res = client.get("/internal/v1/tracking/shipments/ship-demo-1")
    assert ship_res.status_code == 200
    assert ship_res.json()["shipment_id"] == "ship-demo-1"
