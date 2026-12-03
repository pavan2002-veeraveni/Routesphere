'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell } from 'recharts';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button, Card, CardHeader } from '@/components/ui/Primitives';

const COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#6366f1', '#0ea5e9'];

export default function AnalyticsPage() {
  const { data: shipStats } = useQuery({
    queryKey: ['analytics-ship'],
    queryFn: async () => (await apiClient.get('/analytics/shipments')).data,
  });
  const { data: fleetStats } = useQuery({
    queryKey: ['analytics-fleet'],
    queryFn: async () => (await apiClient.get('/analytics/fleet')).data,
  });
  const { data: driverStats } = useQuery({
    queryKey: ['analytics-drivers'],
    queryFn: async () => (await apiClient.get('/analytics/drivers')).data,
  });

  const exportCsv = () => {
    const rows = [['Status', 'Count'], ...((shipStats?.byStatus ?? []) as Array<{ status: string; count: number }>).map((r) => [r.status, String(r.count)])];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'routesphere-analytics.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Logistics Analytics & Reports</h1>
            <p className="text-sm text-slate-500">Shipment distribution, fleet status, and driver throughput.</p>
          </div>
          <Button variant="outline" onClick={exportCsv}>
            Export CSV Report
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader title="Shipments by Lifecycle Status" />
            <div className="p-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={shipStats?.byStatus ?? []}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="status" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#2563eb" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Fleet Status Breakdown"
              subtitle={`Maintenance total: $${fleetStats?.maintenanceSummary?.totalCostUsd ?? 0}`}
            />
            <div className="p-4 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={fleetStats?.byStatus ?? []} dataKey="count" nameKey="status" outerRadius={90} label>
                    {(fleetStats?.byStatus ?? []).map((_: unknown, idx: number) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>

        <Card>
          <CardHeader title="Driver Performance" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Rating</th>
                  <th className="px-4 py-3">Dispatches</th>
                  <th className="px-4 py-3">PODs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(driverStats?.drivers ?? []).map(
                  (d: { id: string; name: string; status: string; rating: number; totalDispatches: number; completedProofs: number }) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-medium">{d.name}</td>
                      <td className="px-4 py-3 text-xs">{d.status}</td>
                      <td className="px-4 py-3">★ {d.rating.toFixed(1)}</td>
                      <td className="px-4 py-3">{d.totalDispatches}</td>
                      <td className="px-4 py-3">{d.completedProofs}</td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}
