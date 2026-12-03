'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Card, Skeleton, statusTone } from '@/components/ui/Primitives';

export default function DriversPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['drivers'],
    queryFn: async () => (await apiClient.get('/drivers?limit=50')).data,
  });

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Drivers Directory</h1>
          <p className="text-sm text-slate-500">Driver availability, CDL credentials, and active assignments.</p>
        </div>

        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(data?.data ?? []).map(
              (d: {
                id: string;
                licenseNumber: string;
                licenseClass: string;
                phone: string;
                status: string;
                rating: number;
                user: { firstName: string; lastName: string; email: string };
                dispatchOrders: Array<{ id: string }>;
              }) => (
                <Card key={d.id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-base font-bold text-slate-900">
                        {d.user.firstName} {d.user.lastName}
                      </div>
                      <div className="text-xs text-slate-500">{d.user.email}</div>
                    </div>
                    <Badge tone={statusTone(d.status)}>{d.status}</Badge>
                  </div>
                  <div className="text-xs text-slate-600 space-y-1 border-t border-slate-100 pt-2">
                    <div>License: {d.licenseNumber} ({d.licenseClass})</div>
                    <div>Phone: {d.phone}</div>
                    <div>Rating: ★ {d.rating.toFixed(1)} · Active Dispatches: {d.dispatchOrders.length}</div>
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
