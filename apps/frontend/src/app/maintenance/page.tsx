'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton, statusTone } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';

export default function MaintenancePage() {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [vehicleId, setVehicleId] = useState('');
  const [maintenanceType, setMaintenanceType] = useState('PREVENTIVE_INSPECTION');
  const [description, setDescription] = useState('');

  const { data: records, isLoading } = useQuery({
    queryKey: ['maintenance'],
    queryFn: async () => (await apiClient.get('/maintenance')).data,
  });

  const { data: vehicles } = useQuery({
    queryKey: ['maint-vehicles'],
    queryFn: async () => (await apiClient.get('/vehicles?limit=50')).data,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      (
        await apiClient.post('/maintenance', {
          vehicleId,
          maintenanceType,
          description,
          scheduledDate: new Date().toISOString(),
        })
      ).data,
    onSuccess: () => {
      pushToast({ title: 'Maintenance scheduled', variant: 'success' });
      setDescription('');
      void qc.invalidateQueries({ queryKey: ['maintenance'] });
    },
    onError: () => pushToast({ title: 'Failed to schedule maintenance', variant: 'error' }),
  });

  const completeMutation = useMutation({
    mutationFn: async (id: string) =>
      (await apiClient.patch(`/maintenance/${id}`, { status: 'COMPLETED', completedDate: new Date().toISOString() })).data,
    onSuccess: () => {
      pushToast({ title: 'Maintenance completed; vehicle available', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['maintenance'] });
    },
  });

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Vehicle Maintenance</h1>
          <p className="text-sm text-slate-500">Schedule service records, track active shop jobs, and release vehicles.</p>
        </div>

        <Card>
          <CardHeader title="Schedule Maintenance" />
          <div className="p-5 flex flex-wrap gap-3 items-end">
            <select
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              className="rounded-lg border px-3 py-2 text-sm bg-white"
            >
              <option value="">Select vehicle...</option>
              {(vehicles?.data ?? []).map((v: { id: string; plateNumber: string }) => (
                <option key={v.id} value={v.id}>
                  {v.plateNumber}
                </option>
              ))}
            </select>
            <input
              value={maintenanceType}
              onChange={(e) => setMaintenanceType(e.target.value)}
              placeholder="Service Type"
              className="rounded-lg border px-3 py-2 text-sm"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description"
              className="flex-1 min-w-[200px] rounded-lg border px-3 py-2 text-sm"
            />
            <Button disabled={!vehicleId || !description || createMutation.isPending} onClick={() => createMutation.mutate()}>
              Schedule
            </Button>
          </div>
        </Card>

        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <Card className="divide-y divide-slate-100">
            {(records?.data ?? []).map(
              (m: {
                id: string;
                maintenanceType: string;
                description: string;
                status: string;
                scheduledDate: string;
                vehicle: { plateNumber: string; make: string; model: string };
              }) => (
                <div key={m.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm">{m.vehicle.plateNumber}</span>
                      <Badge tone={statusTone(m.status)}>{m.status}</Badge>
                      <span className="text-xs text-slate-500">{m.maintenanceType}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1">{m.description}</div>
                  </div>
                  {m.status !== 'COMPLETED' ? (
                    <Button size="sm" variant="outline" onClick={() => completeMutation.mutate(m.id)}>
                      Mark Completed
                    </Button>
                  ) : null}
                </div>
              )
            )}
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}
