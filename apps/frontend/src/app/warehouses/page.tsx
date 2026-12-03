'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';
import { useAuth } from '@/providers/AuthProvider';

export default function WarehousesPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [opType, setOpType] = useState<'INBOUND' | 'OUTBOUND' | 'LOADING' | 'UNLOADING'>('LOADING');
  const [dockDoor, setDockDoor] = useState('DOCK-01');
  const [notes, setNotes] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['warehouses'],
    queryFn: async () => (await apiClient.get('/warehouses')).data,
  });

  const { data: detail } = useQuery({
    queryKey: ['warehouse-detail', selectedId],
    queryFn: async () => (await apiClient.get(`/warehouses/${selectedId}`)).data,
    enabled: Boolean(selectedId),
  });

  const opMutation = useMutation({
    mutationFn: async () =>
      (await apiClient.post(`/warehouses/${selectedId}/operations`, { operationType: opType, dockDoor, notes })).data,
    onSuccess: () => {
      pushToast({ title: 'Warehouse operation recorded', variant: 'success' });
      setNotes('');
      void qc.invalidateQueries({ queryKey: ['warehouse-detail', selectedId] });
    },
    onError: () => pushToast({ title: 'Operation failed', variant: 'error' }),
  });

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Warehouses & Dock Operations</h1>
          <p className="text-sm text-slate-500">Manage storage zones, inventory, and inbound/outbound dock logs.</p>
        </div>

        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-4">
              {(data?.data ?? []).map(
                (w: {
                  id: string;
                  code: string;
                  name: string;
                  city: string;
                  state: string;
                  capacityUnits: number;
                  _count: { inventory: number; operations: number };
                }) => (
                  <Card
                    key={w.id}
                    className={`p-4 cursor-pointer transition-colors ${
                      selectedId === w.id ? 'border-blue-600 ring-1 ring-blue-600' : 'hover:border-slate-300'
                    }`}
                  >
                    <button className="w-full text-left" onClick={() => setSelectedId(w.id)}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">{w.name}</span>
                        <Badge tone="blue">{w.code}</Badge>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {w.city}, {w.state} · Capacity {w.capacityUnits} units
                      </div>
                      <div className="mt-2 text-xs text-slate-600">
                        SKUs: {w._count.inventory} · Operations: {w._count.operations}
                      </div>
                    </button>
                  </Card>
                )
              )}
            </div>

            <div className="lg:col-span-2 space-y-6">
              {detail ? (
                <>
                  <Card>
                    <CardHeader title={`${detail.name} (${detail.code})`} subtitle={detail.address} />
                    <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <h4 className="text-xs font-semibold uppercase text-slate-500 mb-2">Zones</h4>
                        <div className="space-y-2">
                          {detail.zones?.map((z: { id: string; code: string; name: string; zoneType: string }) => (
                            <div key={z.id} className="rounded border p-2.5 text-xs flex justify-between">
                              <span className="font-semibold">{z.code} — {z.name}</span>
                              <Badge>{z.zoneType}</Badge>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <h4 className="text-xs font-semibold uppercase text-slate-500 mb-2">Inventory</h4>
                        <div className="space-y-2">
                          {detail.inventory?.map((i: { id: string; sku: string; itemName: string; quantity: number }) => (
                            <div key={i.id} className="rounded border p-2.5 text-xs flex justify-between">
                              <span>{i.sku}: {i.itemName}</span>
                              <span className="font-bold">{i.quantity}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </Card>

                  {user && ['FLEET_ADMIN', 'WAREHOUSE_OPERATOR'].includes(user.role) ? (
                    <Card>
                      <CardHeader title="Record Dock Operation" />
                      <div className="p-5 flex flex-wrap gap-3 items-end">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">Type</label>
                          <select
                            value={opType}
                            onChange={(e) => setOpType(e.target.value as typeof opType)}
                            className="mt-1 rounded-lg border px-3 py-2 text-sm bg-white"
                          >
                            <option value="INBOUND">INBOUND</option>
                            <option value="OUTBOUND">OUTBOUND</option>
                            <option value="LOADING">LOADING</option>
                            <option value="UNLOADING">UNLOADING</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">Dock Door</label>
                          <input
                            value={dockDoor}
                            onChange={(e) => setDockDoor(e.target.value)}
                            className="mt-1 rounded-lg border px-3 py-2 text-sm"
                          />
                        </div>
                        <div className="flex-1 min-w-[180px]">
                          <label className="block text-xs font-semibold text-slate-700">Notes</label>
                          <input
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Manifest / staging notes"
                            className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                          />
                        </div>
                        <Button onClick={() => opMutation.mutate()} disabled={opMutation.isPending}>
                          Log Operation
                        </Button>
                      </div>
                    </Card>
                  ) : null}

                  <Card>
                    <CardHeader title="Recent Operations" />
                    <div className="divide-y divide-slate-100">
                      {detail.operations?.map((op: { id: string; operationType: string; dockDoor?: string; notes?: string; occurredAt: string }) => (
                        <div key={op.id} className="px-5 py-3 flex justify-between text-xs">
                          <div>
                            <Badge tone="indigo">{op.operationType}</Badge>{' '}
                            <span className="ml-2 font-medium">{op.dockDoor || 'N/A'}</span>
                            {op.notes ? <span className="ml-2 text-slate-500">— {op.notes}</span> : null}
                          </div>
                          <span className="text-slate-400">{new Date(op.occurredAt).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </Card>
                </>
              ) : (
                <Card className="p-8 text-center text-sm text-slate-500">
                  Select a warehouse on the left to inspect zones, inventory, and record dock operations.
                </Card>
              )}
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
