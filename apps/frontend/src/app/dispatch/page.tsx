'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton, statusTone } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';

export default function DispatchPage() {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [shipmentId, setShipmentId] = useState('');
  const [assignState, setAssignState] = useState<Record<string, { driverId: string; vehicleId: string }>>({});

  const { data: dispatches, isLoading } = useQuery({
    queryKey: ['dispatches'],
    queryFn: async () => (await apiClient.get('/dispatch')).data,
  });
  const { data: shipments } = useQuery({
    queryKey: ['dispatch-shipments'],
    queryFn: async () => (await apiClient.get('/shipments?limit=50')).data,
  });
  const { data: drivers } = useQuery({
    queryKey: ['dispatch-drivers'],
    queryFn: async () => (await apiClient.get('/drivers?limit=50')).data,
  });
  const { data: vehicles } = useQuery({
    queryKey: ['dispatch-vehicles'],
    queryFn: async () => (await apiClient.get('/vehicles?limit=50')).data,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      (
        await apiClient.post('/dispatch', {
          shipmentId,
          scheduledStartAt: new Date(Date.now() + 15 * 60000).toISOString(),
          scheduledEndAt: new Date(Date.now() + 5 * 3600000).toISOString(),
        })
      ).data,
    onSuccess: () => {
      pushToast({ title: 'Dispatch order created', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['dispatches'] });
    },
    onError: (err: unknown) =>
      pushToast({
        title: 'Could not create dispatch',
        description: (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message,
        variant: 'error',
      }),
  });

  const assignMutation = useMutation({
    mutationFn: async (vars: { dispatchId: string; driverId: string; vehicleId: string }) =>
      (
        await apiClient.post(
          `/dispatch/${vars.dispatchId}/assign`,
          { driverId: vars.driverId, vehicleId: vars.vehicleId },
          { headers: { 'Idempotency-Key': `ui-assign-${vars.dispatchId}-${vars.driverId}-${vars.vehicleId}` } }
        )
      ).data,
    onSuccess: () => {
      pushToast({ title: 'Driver & vehicle assigned atomically', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['dispatches'] });
    },
    onError: (err: unknown) =>
      pushToast({
        title: 'Assignment conflict or capacity error',
        description:
          (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ||
          'Assignment rejected',
        variant: 'error',
      }),
  });

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dispatch Board</h1>
          <p className="text-sm text-slate-500">
            Transactional driver & vehicle allocation with overlap locking and capacity enforcement.
          </p>
        </div>

        <Card>
          <CardHeader title="Create Dispatch Order" />
          <div className="p-5 flex flex-wrap gap-3 items-end">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs font-semibold text-slate-700">Shipment</label>
              <select
                value={shipmentId}
                onChange={(e) => setShipmentId(e.target.value)}
                className="mt-1 w-full rounded-lg border px-3 py-2 text-sm bg-white"
              >
                <option value="">Select shipment...</option>
                {(shipments?.data ?? []).map((s: { id: string; trackingNumber: string; status: string }) => (
                  <option key={s.id} value={s.id}>
                    {s.trackingNumber} ({s.status})
                  </option>
                ))}
              </select>
            </div>
            <Button disabled={!shipmentId || createMutation.isPending} onClick={() => createMutation.mutate()}>
              Create Dispatch Order
            </Button>
          </div>
        </Card>

        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="space-y-4">
            {(dispatches?.data ?? []).map(
              (d: {
                id: string;
                dispatchNumber: string;
                status: string;
                shipment: { trackingNumber: string; totalWeightKg: number; destinationAddress: string };
                driver?: { user: { firstName: string; lastName: string } } | null;
                vehicle?: { plateNumber: string } | null;
              }) => (
                <Card key={d.id} className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-bold text-slate-900">{d.dispatchNumber}</span>
                      <Badge tone={statusTone(d.status)}>{d.status}</Badge>
                      <span className="text-xs text-slate-500">
                        {d.shipment.trackingNumber} ({d.shipment.totalWeightKg} kg)
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">{d.shipment.destinationAddress}</div>
                    {d.driver && d.vehicle ? (
                      <div className="mt-1 text-xs font-medium text-emerald-700">
                        Assigned: {d.driver.user.firstName} {d.driver.user.lastName} · {d.vehicle.plateNumber}
                      </div>
                    ) : null}
                  </div>

                  {d.status === 'PENDING' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={assignState[d.id]?.driverId ?? ''}
                        onChange={(e) =>
                          setAssignState((prev) => ({
                            ...prev,
                            [d.id]: { driverId: e.target.value, vehicleId: prev[d.id]?.vehicleId ?? '' },
                          }))
                        }
                        className="rounded-lg border px-2.5 py-1.5 text-xs bg-white"
                      >
                        <option value="">Driver...</option>
                        {(drivers?.data ?? []).map((dr: { id: string; status: string; user: { firstName: string; lastName: string } }) => (
                          <option key={dr.id} value={dr.id}>
                            {dr.user.firstName} {dr.user.lastName} ({dr.status})
                          </option>
                        ))}
                      </select>
                      <select
                        value={assignState[d.id]?.vehicleId ?? ''}
                        onChange={(e) =>
                          setAssignState((prev) => ({
                            ...prev,
                            [d.id]: { driverId: prev[d.id]?.driverId ?? '', vehicleId: e.target.value },
                          }))
                        }
                        className="rounded-lg border px-2.5 py-1.5 text-xs bg-white"
                      >
                        <option value="">Vehicle...</option>
                        {(vehicles?.data ?? []).map((v: { id: string; plateNumber: string; maxWeightKg: number; status: string }) => (
                          <option key={v.id} value={v.id}>
                            {v.plateNumber} ({v.maxWeightKg}kg, {v.status})
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        disabled={!assignState[d.id]?.driverId || !assignState[d.id]?.vehicleId || assignMutation.isPending}
                        onClick={() =>
                          assignMutation.mutate({
                            dispatchId: d.id,
                            driverId: assignState[d.id].driverId,
                            vehicleId: assignState[d.id].vehicleId,
                          })
                        }
                      >
                        Assign
                      </Button>
                    </div>
                  ) : null}
                </Card>
              )
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
