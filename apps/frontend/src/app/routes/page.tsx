'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';

const LiveFleetMap = dynamic(
  () => import('@/components/maps/LiveFleetMap').then((m) => m.LiveFleetMap),
  { ssr: false, loading: () => <Skeleton className="h-72 w-full" /> }
);

interface OptimizationResult {
  feasible: boolean;
  total_distance_km: number;
  estimated_duration_minutes: number;
  weight_utilization_pct: number;
  volume_utilization_pct: number;
  constraint_violations: Array<{ stop_id?: string; code: string; message: string }>;
  optimized_stops: Array<{
    sequence_order: number;
    stop_id: string;
    stop_type: string;
    lat: number;
    lng: number;
    address?: string;
    distance_from_prev_km: number;
  }>;
  algorithm_metadata: { algorithm: string; limitations: string[] };
}

export default function RoutesPage() {
  const { pushToast } = useToast();
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [optimization, setOptimization] = useState<OptimizationResult | null>(null);

  const { data: routesData } = useQuery({
    queryKey: ['routes'],
    queryFn: async () => (await apiClient.get('/routes')).data,
  });

  const { data: vehiclesData } = useQuery({
    queryKey: ['routes-vehicles'],
    queryFn: async () => (await apiClient.get('/vehicles?limit=50')).data,
  });

  const optimizeMutation = useMutation({
    mutationFn: async (vehicleId: string) =>
      (
        await apiClient.post<OptimizationResult>('/routes/optimize', {
          vehicleId,
          maxDistanceKm: 450,
          averageSpeedKmh: 65,
          origin: { lat: 41.8868, lng: -87.6572, address: 'Chicago Central Hub' },
          stops: [
            {
              stopId: 'STOP-MKE-1',
              shipmentId: 'SHIP-DEMO-1',
              stopType: 'DELIVERY',
              lat: 43.0306,
              lng: -87.9056,
              address: 'Milwaukee North Depot',
              weightKg: 350,
              volumeM3: 2.5,
            },
            {
              stopId: 'STOP-CHI-2',
              shipmentId: 'SHIP-DEMO-2',
              stopType: 'DELIVERY',
              lat: 41.9103,
              lng: -87.6775,
              address: 'Wicker Park Retail',
              weightKg: 180,
              volumeM3: 1.2,
            },
            {
              stopId: 'STOP-EVN-3',
              shipmentId: 'SHIP-DEMO-3',
              stopType: 'DELIVERY',
              lat: 42.0451,
              lng: -87.6877,
              address: 'Evanston Clinic',
              weightKg: 210,
              volumeM3: 1.4,
            },
          ],
        })
      ).data,
    onSuccess: (res) => {
      setOptimization(res);
      pushToast({
        title: res.feasible ? 'Feasible route optimized' : 'Optimization found constraint violations',
        variant: res.feasible ? 'success' : 'error',
      });
    },
    onError: () => pushToast({ title: 'Route optimizer unavailable', variant: 'error' }),
  });

  const mapMarkers =
    optimization?.optimized_stops.map((s) => ({
      id: s.stop_id,
      label: `#${s.sequence_order} ${s.address || s.stop_id}`,
      sublabel: `${s.distance_from_prev_km} km leg`,
      lat: s.lat,
      lng: s.lng,
      kind: 'stop' as const,
    })) ?? [];

  const polyline: Array<[number, number]> = optimization
    ? [[41.8868, -87.6572], ...optimization.optimized_stops.map((s) => [s.lat, s.lng] as [number, number])]
    : [];

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Routes & Python Route Optimizer</h1>
          <p className="text-sm text-slate-500">
            Sequence multi-stop deliveries with capacity, distance, and time-window constraint checking.
          </p>
        </div>

        <Card>
          <CardHeader title="Run Optimization Engine" subtitle="Calls Python FastAPI Route Optimizer (:8002) via Express" />
          <div className="p-5 flex flex-wrap gap-3 items-end">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs font-semibold text-slate-700">Select Fleet Vehicle</label>
              <select
                value={selectedVehicleId}
                onChange={(e) => setSelectedVehicleId(e.target.value)}
                className="mt-1 w-full rounded-lg border px-3 py-2 text-sm bg-white"
              >
                <option value="">Choose vehicle...</option>
                {(vehiclesData?.data ?? []).map((v: { id: string; plateNumber: string; maxWeightKg: number; status: string }) => (
                  <option key={v.id} value={v.id}>
                    {v.plateNumber} ({v.maxWeightKg} kg, {v.status})
                  </option>
                ))}
              </select>
            </div>
            <Button
              disabled={!selectedVehicleId || optimizeMutation.isPending}
              onClick={() => optimizeMutation.mutate(selectedVehicleId)}
            >
              {optimizeMutation.isPending ? 'Optimizing...' : 'Optimize 3-Stop Midwest Route'}
            </Button>
          </div>
        </Card>

        {optimization ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader
                title="Optimized Sequence"
                subtitle={`${optimization.total_distance_km} km · ~${optimization.estimated_duration_minutes} min · Weight ${optimization.weight_utilization_pct}%`}
                action={
                  <Badge tone={optimization.feasible ? 'green' : 'red'}>
                    {optimization.feasible ? 'FEASIBLE' : 'VIOLATIONS'}
                  </Badge>
                }
              />
              <div className="p-5 space-y-3">
                {optimization.optimized_stops.map((s) => (
                  <div key={s.stop_id} className="flex items-center justify-between rounded-lg border p-3 text-xs">
                    <div>
                      <span className="font-bold text-blue-600">#{s.sequence_order}</span>{' '}
                      <span className="font-semibold">{s.address || s.stop_id}</span>
                    </div>
                    <span className="text-slate-500">+{s.distance_from_prev_km} km</span>
                  </div>
                ))}

                {optimization.constraint_violations.length > 0 ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                    {optimization.constraint_violations.map((v, idx) => (
                      <div key={idx}>
                        <strong>{v.code}:</strong> {v.message}
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600">
                  <strong>Algorithm:</strong> {optimization.algorithm_metadata.algorithm}
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    {optimization.algorithm_metadata.limitations.map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="Optimized Route Visualization" />
              <div className="p-4">
                <LiveFleetMap markers={mapMarkers} polyline={polyline} heightClass="h-80" />
              </div>
            </Card>
          </div>
        ) : null}

        <Card>
          <CardHeader title="Saved Routes" />
          <div className="divide-y divide-slate-100">
            {(routesData?.data ?? []).map((r: { id: string; name: string; status: string; totalDistanceKm: number; estimatedDurationMin: number }) => (
              <div key={r.id} className="px-5 py-3 flex items-center justify-between text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{r.name}</div>
                  <div className="text-xs text-slate-500">
                    {r.totalDistanceKm} km · {r.estimatedDurationMin} min
                  </div>
                </div>
                <Badge tone="blue">{r.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}
