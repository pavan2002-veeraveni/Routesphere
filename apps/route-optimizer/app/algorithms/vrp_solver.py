from datetime import datetime, timedelta, timezone
import math
import time
import numpy as np

from app.schemas.optimizer import (
    ConstraintViolation,
    OptimizedStopOutput,
    RouteOptimizeRequest,
    RouteOptimizeResponse,
    RouteStopInput,
)

ROAD_CIRCUITY_FACTOR = 1.22


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lng / 2) ** 2
    )
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a))) * ROAD_CIRCUITY_FACTOR


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def build_distance_matrix(points: list[tuple[float, float]]) -> np.ndarray:
    n = len(points)
    matrix = np.zeros((n, n), dtype=np.float64)
    for i in range(n):
        for j in range(i + 1, n):
            d = haversine_km(points[i][0], points[i][1], points[j][0], points[j][1])
            matrix[i, j] = d
            matrix[j, i] = d
    return matrix


def simulate_schedule(
    sequence: list[int],
    stops: list[RouteStopInput],
    dist_matrix: np.ndarray,
    departure: datetime,
    speed_kmh: float,
) -> tuple[float, int, list[tuple[datetime, datetime, bool]], list[ConstraintViolation]]:
    cur_idx = 0  # index 0 in dist_matrix is origin
    cur_time = departure
    total_dist = 0.0
    timings: list[tuple[datetime, datetime, bool]] = []
    violations: list[ConstraintViolation] = []
    visited_stop_ids: set[str] = set()

    for stop_idx in sequence:
        matrix_idx = stop_idx + 1
        stop = stops[stop_idx]
        leg_km = float(dist_matrix[cur_idx, matrix_idx])
        total_dist += leg_km
        travel_min = (leg_km / speed_kmh) * 60.0
        arrival = cur_time + timedelta(minutes=travel_min)

        if stop.paired_pickup_stop_id and stop.paired_pickup_stop_id not in visited_stop_ids:
            violations.append(
                ConstraintViolation(
                    stop_id=stop.stop_id,
                    code="PRECEDENCE_VIOLATION",
                    message=f"Delivery stop {stop.stop_id} scheduled before pickup {stop.paired_pickup_stop_id}.",
                )
            )

        window_ok = True
        effective_start = arrival
        if stop.window_start:
            w_start = ensure_utc(stop.window_start)
            if arrival < w_start:
                effective_start = w_start
        if stop.window_end:
            w_end = ensure_utc(stop.window_end)
            if arrival > w_end:
                window_ok = False
                violations.append(
                    ConstraintViolation(
                        stop_id=stop.stop_id,
                        code="TIME_WINDOW_VIOLATION",
                        message=f"Estimated arrival {arrival.isoformat()} exceeds window end {w_end.isoformat()}.",
                    )
                )

        depart = effective_start + timedelta(minutes=stop.service_minutes)
        timings.append((arrival, depart, window_ok))
        visited_stop_ids.add(stop.stop_id)
        cur_idx = matrix_idx
        cur_time = depart

    total_duration_min = int(round((cur_time - departure).total_seconds() / 60.0))
    return total_dist, total_duration_min, timings, violations


def optimize_route(req: RouteOptimizeRequest) -> RouteOptimizeResponse:
    t0 = time.perf_counter()
    departure = ensure_utc(req.departure_time) if req.departure_time else datetime.now(timezone.utc)
    stops = req.stops
    violations: list[ConstraintViolation] = []
    infeasible_stops: list[str] = []

    if not req.vehicle_available:
        violations.append(
            ConstraintViolation(code="VEHICLE_UNAVAILABLE", message=f"Vehicle {req.vehicle_id} is not available.")
        )
    if not req.driver_available:
        violations.append(
            ConstraintViolation(code="DRIVER_UNAVAILABLE", message=f"Driver {req.driver_id or 'unassigned'} is not available.")
        )

    # Check cargo capacity across pickups (or total unique shipment loads when only delivery stops passed)
    total_weight = sum(s.weight_kg for s in stops if s.stop_type != "PICKUP") or sum(s.weight_kg for s in stops)
    total_volume = sum(s.volume_m3 for s in stops if s.stop_type != "PICKUP") or sum(s.volume_m3 for s in stops)

    if total_weight > req.vehicle_capacity_kg:
        violations.append(
            ConstraintViolation(
                code="WEIGHT_CAPACITY_EXCEEDED",
                message=f"Total cargo weight {total_weight:.1f} kg exceeds vehicle capacity {req.vehicle_capacity_kg:.1f} kg.",
            )
        )
    if total_volume > req.vehicle_capacity_m3:
        violations.append(
            ConstraintViolation(
                code="VOLUME_CAPACITY_EXCEEDED",
                message=f"Total cargo volume {total_volume:.2f} m3 exceeds vehicle capacity {req.vehicle_capacity_m3:.2f} m3.",
            )
        )

    points = [(req.origin.lat, req.origin.lng)] + [(s.lat, s.lng) for s in stops]
    dist_matrix = build_distance_matrix(points)

    # Phase 1: Precedence-aware Nearest Neighbor constructive heuristic
    n = len(stops)
    remaining = set(range(n))
    sequence: list[int] = []
    visited_ids: set[str] = set()
    cur_matrix_idx = 0

    while remaining:
        eligible = [
            idx
            for idx in remaining
            if not stops[idx].paired_pickup_stop_id
            or stops[idx].paired_pickup_stop_id in visited_ids
            or all(s.stop_id != stops[idx].paired_pickup_stop_id for s in stops)
        ]
        if not eligible:
            # Break potential cycle explicitly and report violation
            eligible = sorted(remaining)

        best_idx = min(
            eligible,
            key=lambda idx: (
                float(dist_matrix[cur_matrix_idx, idx + 1]),
                ensure_utc(stops[idx].window_end).timestamp() if stops[idx].window_end else float("inf"),
            ),
        )
        sequence.append(best_idx)
        visited_ids.add(stops[best_idx].stop_id)
        remaining.remove(best_idx)
        cur_matrix_idx = best_idx + 1

    # Phase 2: Constrained 2-opt local search refinement
    best_dist, best_dur, best_timings, seq_violations = simulate_schedule(
        sequence, stops, dist_matrix, departure, req.average_speed_kmh
    )
    if n >= 3:
        improved = True
        passes = 0
        while improved and passes < 20:
            improved = False
            passes += 1
            for i in range(n - 1):
                for j in range(i + 1, n):
                    candidate = sequence[:i] + list(reversed(sequence[i : j + 1])) + sequence[j + 1 :]
                    cand_dist, cand_dur, cand_timings, cand_violations = simulate_schedule(
                        candidate, stops, dist_matrix, departure, req.average_speed_kmh
                    )
                    if cand_dist + 1e-6 < best_dist and len(cand_violations) <= len(seq_violations):
                        sequence = candidate
                        best_dist = cand_dist
                        best_dur = cand_dur
                        best_timings = cand_timings
                        seq_violations = cand_violations
                        improved = True

    violations.extend(seq_violations)
    if best_dist > req.max_distance_km:
        violations.append(
            ConstraintViolation(
                code="MAX_DISTANCE_EXCEEDED",
                message=f"Total route distance {best_dist:.2f} km exceeds vehicle max {req.max_distance_km:.2f} km.",
            )
        )

    for v in violations:
        if v.stop_id and v.stop_id not in infeasible_stops:
            infeasible_stops.append(v.stop_id)

    optimized_stops: list[OptimizedStopOutput] = []
    cum_dist = 0.0
    prev_m_idx = 0
    for seq_pos, stop_idx in enumerate(sequence, start=1):
        stop = stops[stop_idx]
        m_idx = stop_idx + 1
        leg_km = round(float(dist_matrix[prev_m_idx, m_idx]), 2)
        cum_dist = round(cum_dist + leg_km, 2)
        arr, dep, win_ok = best_timings[seq_pos - 1]
        optimized_stops.append(
            OptimizedStopOutput(
                sequence_order=seq_pos,
                stop_id=stop.stop_id,
                shipment_id=stop.shipment_id,
                stop_type=stop.stop_type,
                lat=stop.lat,
                lng=stop.lng,
                address=stop.address,
                distance_from_prev_km=leg_km,
                cumulative_distance_km=cum_dist,
                estimated_arrival_at=arr,
                estimated_departure_at=dep,
                window_respected=win_ok,
            )
        )
        prev_m_idx = m_idx

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return RouteOptimizeResponse(
        vehicle_id=req.vehicle_id,
        driver_id=req.driver_id,
        feasible=len(violations) == 0,
        optimized_stops=optimized_stops,
        infeasible_stops=infeasible_stops,
        constraint_violations=violations,
        total_distance_km=round(best_dist, 2),
        estimated_duration_minutes=best_dur,
        total_weight_kg=round(total_weight, 2),
        total_volume_m3=round(total_volume, 2),
        weight_utilization_pct=round((total_weight / req.vehicle_capacity_kg) * 100.0, 1),
        volume_utilization_pct=round((total_volume / req.vehicle_capacity_m3) * 100.0, 1),
        algorithm_metadata={
            "algorithm": "precedence-aware-nearest-neighbor+2opt",
            "time_complexity": "O(N^2) constructive + bounded 2-opt local search",
            "compute_time_ms": elapsed_ms,
            "road_circuity_factor": ROAD_CIRCUITY_FACTOR,
            "limitations": [
                "Heuristic solver; does not guarantee global TSP-TW optimum for large N.",
                "Single-vehicle route optimization; multi-vehicle fleet partitioning is performed upstream during dispatch.",
                "Distances use haversine * 1.22 circuity rather than live turn-by-turn road network graphs.",
            ],
        },
    )
