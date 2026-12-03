'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ALLOWED_SHIPMENT_TRANSITIONS, ShipmentStatus } from '@routesphere/shared-types';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton, statusTone } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';
import { useAuth } from '@/providers/AuthProvider';

export default function ShipmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const { data: shipment, isLoading } = useQuery({
    queryKey: ['shipment', id],
    queryFn: async () => (await apiClient.get(`/shipments/${id}`)).data,
  });

  const transitionMutation = useMutation({
    mutationFn: async (nextStatus: ShipmentStatus) =>
      (await apiClient.patch(`/shipments/${id}`, { status: nextStatus, reason: 'UI workflow transition' })).data,
    onSuccess: () => {
      pushToast({ title: 'Shipment status updated', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['shipment', id] });
    },
    onError: (err: unknown) => {
      pushToast({
        title: 'Status transition failed',
        description:
          (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ||
          'Transition rejected',
        variant: 'error',
      });
    },
  });

  const etaMutation = useMutation({
    mutationFn: async () => (await apiClient.post('/eta/recalculate', { shipmentId: id, delayFactor: 1.0 })).data,
    onSuccess: () => {
      pushToast({ title: 'ETA recalculated', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['shipment', id] });
    },
  });

  if (isLoading || !shipment) {
    return (
      <DashboardShell>
        <Skeleton className="h-72 w-full" />
      </DashboardShell>
    );
  }

  const nextStatuses = (ALLOWED_SHIPMENT_TRANSITIONS[shipment.status as ShipmentStatus] ?? []).filter(
    (s) => s !== 'CANCELLED'
  );

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-900">{shipment.trackingNumber}</h1>
              <Badge tone={statusTone(shipment.status)}>{shipment.status}</Badge>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              {shipment.originAddress} → {shipment.destinationAddress}
            </p>
          </div>
          {user && ['FLEET_ADMIN', 'DISPATCHER'].includes(user.role) ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => etaMutation.mutate()} disabled={etaMutation.isPending}>
                Recalculate ETA
              </Button>
              {nextStatuses.map((ns) => (
                <Button
                  key={ns}
                  size="sm"
                  onClick={() => transitionMutation.mutate(ns)}
                  disabled={transitionMutation.isPending}
                >
                  Mark {ns}
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2">
            <CardHeader title="Stops & Execution Timeline" />
            <div className="p-5 space-y-4">
              {shipment.stops?.map((stop: { id: string; stopOrder: number; stopType: string; address: string; status: string }) => (
                <div key={stop.id} className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      Stop #{stop.stopOrder} — {stop.stopType}
                    </div>
                    <div className="text-xs text-slate-500">{stop.address}</div>
                  </div>
                  <Badge tone={statusTone(stop.status)}>{stop.status}</Badge>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Latest ETA & Cargo" />
            <div className="p-5 space-y-3 text-sm">
              <div>
                <span className="text-xs text-slate-500">Weight / Volume:</span>
                <div className="font-semibold">
                  {shipment.totalWeightKg} kg / {shipment.totalVolumeM3} m³
                </div>
              </div>
              {shipment.etaPredictions?.[0] ? (
                <div>
                  <span className="text-xs text-slate-500">Predicted ETA:</span>
                  <div className="font-semibold">
                    {new Date(shipment.etaPredictions[0].predictedEta).toLocaleString()}
                  </div>
                  <div className="text-xs text-slate-500">
                    Remaining: {shipment.etaPredictions[0].remainingDistanceKm} km
                    {shipment.etaPredictions[0].isDelayed
                      ? ` (Delayed ${shipment.etaPredictions[0].delayMinutes}m)`
                      : ' (On Time)'}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-500">No ETA calculation recorded yet.</div>
              )}
            </div>
          </Card>
        </div>

        <Card>
          <CardHeader title="Status Audit History" />
          <div className="divide-y divide-slate-100">
            {shipment.statusHistory?.map(
              (h: { id: string; fromStatus: string | null; toStatus: string; reason: string | null; occurredAt: string; actor: { firstName: string; lastName: string } }) => (
                <div key={h.id} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold">
                      {h.fromStatus ?? 'INIT'} → {h.toStatus}
                    </span>{' '}
                    <span className="text-slate-500">by {h.actor.firstName} {h.actor.lastName}</span>
                    {h.reason ? <div className="text-slate-500 mt-0.5">{h.reason}</div> : null}
                  </div>
                  <span className="text-slate-400">{new Date(h.occurredAt).toLocaleString()}</span>
                </div>
              )
            )}
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}
