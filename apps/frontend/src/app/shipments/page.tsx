'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Card, EmptyState, Skeleton, statusTone } from '@/components/ui/Primitives';
import { useAuth } from '@/providers/AuthProvider';

interface ShipmentRow {
  id: string;
  trackingNumber: string;
  status: string;
  priority: string;
  totalWeightKg: number;
  originAddress: string;
  destinationAddress: string;
  scheduledDeliveryAt: string;
}

function ShipmentsContent() {
  const { user } = useAuth();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get('search') ?? '');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['shipments', page, search, statusFilter],
    queryFn: async () => {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) qs.set('search', search);
      if (statusFilter) qs.set('status', statusFilter);
      return (await apiClient.get<{ data: ShipmentRow[]; meta: { total: number; totalPages: number } }>(`/shipments?${qs}`)).data;
    },
  });

  return (
    <DashboardShell>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Shipments</h1>
            <p className="text-sm text-slate-500">End-to-end shipment lifecycle, filtering, and tracking.</p>
          </div>
          {user && ['FLEET_ADMIN', 'DISPATCHER', 'CUSTOMER'].includes(user.role) ? (
            <Link
              href="/shipments/new"
              className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              + Create Shipment
            </Link>
          ) : null}
        </div>

        <Card className="p-4 flex flex-col sm:flex-row gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter by tracking # or address..."
            className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
          >
            <option value="">All Statuses</option>
            {['CREATED', 'CONFIRMED', 'READY_FOR_DISPATCH', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'FAILED_DELIVERY'].map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </Card>

        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : isError ? (
          <Card className="p-6 text-sm text-red-600">Failed to load shipments from backend API.</Card>
        ) : !data?.data.length ? (
          <EmptyState title="No matching shipments" description="Try adjusting your filters or create a new shipment." />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Tracking #</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Destination</th>
                    <th className="px-4 py-3">Weight</th>
                    <th className="px-4 py-3">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.data.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-blue-600">
                        <Link href={`/shipments/${s.id}`} className="hover:underline">
                          {s.trackingNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(s.status)}>{s.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">{s.priority}</td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">{s.destinationAddress}</td>
                      <td className="px-4 py-3 text-xs">{s.totalWeightKg} kg</td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {new Date(s.scheduledDeliveryAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
              <span>
                Page {page} of {data.meta.totalPages} ({data.meta.total} total)
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded border px-2.5 py-1 disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  disabled={page >= data.meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded border px-2.5 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}

export default function ShipmentsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm">Loading shipments...</div>}>
      <ShipmentsContent />
    </Suspense>
  );
}
