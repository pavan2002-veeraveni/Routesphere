'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';
import { useAuth } from '@/providers/AuthProvider';

const LiveFleetMap = dynamic(
  () => import('@/components/maps/LiveFleetMap').then((m) => m.LiveFleetMap),
  { ssr: false, loading: () => <Skeleton className="h-96 w-full" /> }
);

export default function TrackingPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [scenario, setScenario] = useState('normal');

  const isStaff = user && ['FLEET_ADMIN', 'DISPATCHER'].includes(user.role);

  const { data: vehiclesData } = useQuery({
    queryKey: ['tracking-vehicles'],
    queryFn: async () => (await apiClient.get('/vehicles?limit=50')).data,
    enabled: Boolean(isStaff),
    refetchInterval: 10_000,
  });

  const { data: historyData } = useQuery({
    queryKey: ['vehicle-gps-history', selectedVehicleId],
    queryFn: async () => (await apiClient.get(`/tracking/vehicles/${selectedVehicleId}/history?limit=25`)).data,
    enabled: Boolean(isStaff && selectedVehicleId),
  });

  const simMutation = useMutation({
    mutationFn: async () =>
      (
        await apiClient.post('/tracking/simulator/run', {
          vehicle_id: selectedVehicleId,
          scenario,
          steps: 5,
        })
      ).data,
    onSuccess: (res) => {
      pushToast({
        title: `Simulated "${scenario}" GPS batch (${res.events_submitted} pings)`,
        variant: 'success',
      });
      void qc.invalidateQueries({ queryKey: ['tracking-vehicles'] });
      void qc.invalidateQueries({ queryKey: ['vehicle-gps-history', selectedVehicleId] });
    },
    onError: () => pushToast({ title: 'GPS simulator failed (check tracking-service)', variant: 'error' }),
  });

  const markers =
    (vehiclesData?.data ?? [])
      .filter((v: { latestLocation?: { lat: number; lng: number } | null }) => v.latestLocation)
      .map(
        (v: {
          id: string;
          plateNumber: string;
          latestLocation: { lat: number; lng: number; speedKmh?: number | null; recordedAt: string };
        }) => ({
          id: v.id,
          label: v.plateNumber,
          sublabel: `${v.latestLocation.speedKmh ?? 0} km/h · ${new Date(v.latestLocation.recordedAt).toLocaleTimeString()}`,
          lat: v.latestLocation.lat,
          lng: v.latestLocation.lng,
          kind: 'vehicle' as const,
        })
      );

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Real-Time GPS Tracking & Telemetry</h1>
          <p className="text-sm text-slate-500">
            Live derived vehicle projections, immutable GPS history, and built-in scenario simulator.
          </p>
        </div>

        <Card>
          <CardHeader title="Fleet Live Map" subtitle={`${markers.length} active vehicle projections`} />
          <div className="p-4">
            <LiveFleetMap markers={markers} heightClass="h-96" />
          </div>
        </Card>

        {isStaff ? (
          <Card>
            <CardHeader title="GPS Simulator & Telemetry History" subtitle="Test normal, delayed, duplicate, out-of-order, invalid & dropout pings" />
            <div className="p-5 space-y-4">
              <div className="flex flex-wrap gap-3 items-end">
                <div className="min-w-[220px]">
                  <label className="block text-xs font-semibold text-slate-700">Vehicle</label>
                  <select
                    value={selectedVehicleId}
                    onChange={(e) => setSelectedVehicleId(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Select vehicle...</option>
                    {(vehiclesData?.data ?? []).map((v: { id: string; plateNumber: string }) => (
                      <option key={v.id} value={v.id}>
                        {v.plateNumber}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Scenario</label>
                  <select
                    value={scenario}
                    onChange={(e) => setScenario(e.target.value)}
                    className="mt-1 rounded-lg border px-3 py-2 text-sm bg-white"
                  >
                    <option value="normal">Normal Movement</option>
                    <option value="delayed">Delayed / Stale Pings</option>
                    <option value="duplicate">Duplicate Event ID</option>
                    <option value="out_of_order">Out-of-Order Arrival</option>
                    <option value="invalid">Invalid Coordinates</option>
                    <option value="dropout">Signal Dropout</option>
                  </select>
                </div>
                <Button disabled={!selectedVehicleId || simMutation.isPending} onClick={() => simMutation.mutate()}>
                  {simMutation.isPending ? 'Simulating...' : 'Run GPS Simulation'}
                </Button>
              </div>

              {historyData?.events?.length ? (
                <div className="overflow-x-auto border rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Event ID</th>
                        <th className="px-3 py-2">Coords</th>
                        <th className="px-3 py-2">Speed</th>
                        <th className="px-3 py-2">Recorded</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {historyData.events.map(
                        (e: {
                          eventId: string;
                          lat: number;
                          lng: number;
                          speedKmh?: number;
                          recordedAt: string;
                          isValid: boolean;
                          staleProjectionSkip: boolean;
                        }) => (
                          <tr key={e.eventId}>
                            <td className="px-3 py-2 font-mono">{e.eventId}</td>
                            <td className="px-3 py-2">
                              {e.lat.toFixed(4)}, {e.lng.toFixed(4)}
                            </td>
                            <td className="px-3 py-2">{e.speedKmh ?? '-'} km/h</td>
                            <td className="px-3 py-2">{new Date(e.recordedAt).toLocaleTimeString()}</td>
                            <td className="px-3 py-2">
                              <Badge tone={e.isValid ? (e.staleProjectionSkip ? 'amber' : 'green') : 'red'}>
                                {!e.isValid ? 'INVALID' : e.staleProjectionSkip ? 'OUT_OF_ORDER' : 'VALID'}
                              </Badge>
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </Card>
        ) : null}
      </div>
    </DashboardShell>
  );
}
