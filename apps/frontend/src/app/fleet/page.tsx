'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton, statusTone } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';
import { useAuth } from '@/providers/AuthProvider';

export default function FleetPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    vin: '',
    plateNumber: '',
    make: 'Freightliner',
    model: 'Sprinter 2500',
    year: 2025,
    vehicleType: 'CARGO_VAN',
    maxWeightKg: 1800,
    maxVolumeM3: 14,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['vehicles'],
    queryFn: async () => (await apiClient.get('/vehicles?limit=50')).data,
  });

  const createMutation = useMutation({
    mutationFn: async () => (await apiClient.post('/vehicles', form)).data,
    onSuccess: () => {
      pushToast({ title: 'Vehicle registered', variant: 'success' });
      setShowForm(false);
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
    onError: () => pushToast({ title: 'Failed to register vehicle', variant: 'error' }),
  });

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Fleet Vehicles</h1>
            <p className="text-sm text-slate-500">Manage vehicle capacity, availability, and live GPS projection.</p>
          </div>
          {user?.role === 'FLEET_ADMIN' ? (
            <Button onClick={() => setShowForm((s) => !s)}>{showForm ? 'Close Form' : '+ Register Vehicle'}</Button>
          ) : null}
        </div>

        {showForm ? (
          <Card>
            <CardHeader title="Add Vehicle" />
            <div className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <input
                placeholder="VIN (e.g. 1FTBW2CM8KKA12345)"
                value={form.vin}
                onChange={(e) => setForm({ ...form, vin: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
              />
              <input
                placeholder="Plate (e.g. RS-VAN-501)"
                value={form.plateNumber}
                onChange={(e) => setForm({ ...form, plateNumber: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
              />
              <input
                placeholder="Make"
                value={form.make}
                onChange={(e) => setForm({ ...form, make: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
              />
              <input
                placeholder="Model"
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="rounded-lg border px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Max Weight (kg)"
                value={form.maxWeightKg}
                onChange={(e) => setForm({ ...form, maxWeightKg: Number(e.target.value) })}
                className="rounded-lg border px-3 py-2 text-sm"
              />
              <input
                type="number"
                placeholder="Max Volume (m3)"
                value={form.maxVolumeM3}
                onChange={(e) => setForm({ ...form, maxVolumeM3: Number(e.target.value) })}
                className="rounded-lg border px-3 py-2 text-sm"
              />
              <div className="sm:col-span-3 flex justify-end">
                <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending}>
                  Save Vehicle
                </Button>
              </div>
            </div>
          </Card>
        ) : null}

        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(data?.data ?? []).map(
              (v: {
                id: string;
                plateNumber: string;
                vin: string;
                make: string;
                model: string;
                year: number;
                vehicleType: string;
                maxWeightKg: number;
                maxVolumeM3: number;
                status: string;
                currentOdometerKm: number;
              }) => (
                <Card key={v.id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-base font-bold text-slate-900">{v.plateNumber}</div>
                      <div className="text-xs text-slate-500">
                        {v.year} {v.make} {v.model}
                      </div>
                    </div>
                    <Badge tone={statusTone(v.status)}>{v.status}</Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-2 border-t border-slate-100">
                    <div>Capacity: {v.maxWeightKg} kg</div>
                    <div>Volume: {v.maxVolumeM3} m³</div>
                    <div>Type: {v.vehicleType}</div>
                    <div>Odometer: {v.currentOdometerKm} km</div>
                  </div>
                </Card>
              )
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
