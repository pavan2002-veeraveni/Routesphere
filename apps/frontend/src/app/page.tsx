'use client';

import React from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { AlertTriangle, CheckCircle2, Clock, Package, Truck, Users } from 'lucide-react';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Card, CardHeader, Skeleton, statusTone } from '@/components/ui/Primitives';
import { useAuth } from '@/providers/AuthProvider';

const LiveFleetMap = dynamic(
  () => import('@/components/maps/LiveFleetMap').then((m) => m.LiveFleetMap),
  { ssr: false, loading: () => <Skeleton className="h-80 w-full" /> }
);

interface DashboardResponse {
  kpis: {
    totalShipments: number;
    activeDeliveries: number;
    deliveredShipments: number;
    delayedShipments: number;
    availableVehicles: number;
    activeDrivers: number;
    pendingDispatches: number;
    deliverySuccessRate: number;
    fleetUtilizationPct: number;
  };
  recentActivities: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    occurredAt: string;
    shipment: { trackingNumber: string };
    actor: { firstName: string; lastName: string };
  }>;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const isStaff = user && ['FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR'].includes(user.role);

  const { data: dash, isLoading: dashLoading } = useQuery({
    queryKey: ['dashboard-kpis'],
    queryFn: async () => (await apiClient.get<DashboardResponse>('/analytics/dashboard')).data,
    enabled: Boolean(isStaff),
  });

  const { data: statusBreakdown } = useQuery({
    queryKey: ['analytics-shipments'],
    queryFn: async () =>
      (await apiClient.get<{ byStatus: Array<{ status: string; count: number }> }>('/analytics/shipments')).data,
    enabled: Boolean(isStaff),
  });

  const { data: vehiclesData } = useQuery({
    queryKey: ['dashboard-vehicles'],
    queryFn: async () =>
      (
        await apiClient.get<{
          data: Array<{
            id: string;
            plateNumber: string;
            make: string;
            model: string;
            status: string;
            latestLocation?: { lat: number; lng: number; speedKmh?: number | null } | null;
          }>;
        }>('/vehicles?limit=50')
      ).data,
    enabled: Boolean(user && ['FLEET_ADMIN', 'DISPATCHER'].includes(user.role)),
  });

  const { data: shipmentsData } = useQuery({
    queryKey: ['dashboard-shipments'],
    queryFn: async () =>
      (
        await apiClient.get<{
          data: Array<{
            id: string;
            trackingNumber: string;
            status: string;
            destinationAddress: string;
            scheduledDeliveryAt: string;
          }>;
        }>('/shipments?limit=8')
      ).data,
    enabled: Boolean(user),
  });

  const markers =
    vehiclesData?.data
      .filter((v) => v.latestLocation)
      .map((v) => ({
        id: v.id,
        label: v.plateNumber,
        sublabel: `${v.make} ${v.model} (${v.status})`,
        lat: v.latestLocation!.lat,
        lng: v.latestLocation!.lng,
        kind: 'vehicle' as const,
      })) ?? [];

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Operations Control Tower</h1>
            <p className="text-sm text-slate-500">
              {user?.role === 'CUSTOMER'
                ? 'Track your authorized shipments and delivery confirmations.'
                : user?.role === 'DRIVER'
                  ? 'View your assigned routes, deliveries, and proof-of-delivery tasks.'
                  : 'Real-time overview of shipments, fleet utilization, dispatch, and delays.'}
            </p>
          </div>
          <div className="flex gap-2">
            {user && ['FLEET_ADMIN', 'DISPATCHER', 'CUSTOMER'].includes(user.role) ? (
              <Link
                href="/shipments/new"
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                + New Shipment
              </Link>
            ) : null}
            {user?.role === 'DRIVER' ? (
              <Link
                href="/deliveries"
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                My Delivery Tasks
              </Link>
            ) : null}
          </div>
        </div>

        {isStaff ? (
          dashLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-24" />
              ))}
            </div>
          ) : dash ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <KpiCard label="Total Shipments" value={dash.kpis.totalShipments} icon={Package} />
              <KpiCard label="Active Deliveries" value={dash.kpis.activeDeliveries} icon={Truck} />
              <KpiCard label="Delivered" value={dash.kpis.deliveredShipments} icon={CheckCircle2} tone="green" />
              <KpiCard label="Delayed Alerts" value={dash.kpis.delayedShipments} icon={AlertTriangle} tone="red" />
              <KpiCard label="Available Vehicles" value={dash.kpis.availableVehicles} icon={Truck} />
              <KpiCard label="Active Drivers" value={dash.kpis.activeDrivers} icon={Users} />
              <KpiCard label="Pending Dispatches" value={dash.kpis.pendingDispatches} icon={Clock} tone="amber" />
              <KpiCard
                label="Success / Utilization"
                value={`${dash.kpis.deliverySuccessRate}% / ${dash.kpis.fleetUtilizationPct}%`}
                icon={CheckCircle2}
              />
            </div>
          ) : null
        ) : null}

        {isStaff ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader title="Shipment Volume by Status" subtitle="Live PostgreSQL aggregate" />
              <div className="p-4 h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={statusBreakdown?.byStatus ?? []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="status" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Live Fleet Tracking Map"
                subtitle={`${markers.length} vehicle(s) with latest GPS projection`}
                action={
                  <Link href="/tracking" className="text-xs font-semibold text-blue-600 hover:underline">
                    Full Map →
                  </Link>
                }
              />
              <div className="p-4">
                <LiveFleetMap markers={markers} heightClass="h-72" />
              </div>
            </Card>
          </div>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader
              title="Recent Shipments"
              action={
                <Link href="/shipments" className="text-xs font-semibold text-blue-600 hover:underline">
                  View all →
                </Link>
              }
            />
            <div className="divide-y divide-slate-100">
              {(shipmentsData?.data ?? []).map((s) => (
                <Link
                  key={s.id}
                  href={`/shipments/${s.id}`}
                  className="flex items-center justify-between px-5 py-3 hover:bg-slate-50"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{s.trackingNumber}</div>
                    <div className="text-xs text-slate-500 truncate max-w-xs">{s.destinationAddress}</div>
                  </div>
                  <Badge tone={statusTone(s.status)}>{s.status}</Badge>
                </Link>
              ))}
              {!shipmentsData?.data?.length ? (
                <div className="px-5 py-6 text-xs text-slate-500">No shipments found for your account.</div>
              ) : null}
            </div>
          </Card>

          {isStaff ? (
            <Card>
              <CardHeader title="Recent Status Transitions" subtitle="Immutable audit trail" />
              <div className="divide-y divide-slate-100">
                {(dash?.recentActivities ?? []).map((act) => (
                  <div key={act.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        {act.shipment.trackingNumber}: {act.fromStatus ?? 'INIT'} → {act.toStatus}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        by {act.actor.firstName} {act.actor.lastName}
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(act.occurredAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </DashboardShell>
  );
}

function KpiCard({
  label,
  value,
  icon: Icon,
  tone = 'blue',
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'blue' | 'green' | 'red' | 'amber';
}) {
  const colors = {
    blue: 'bg-blue-50 text-blue-600',
    green: 'bg-emerald-50 text-emerald-600',
    red: 'bg-red-50 text-red-600',
    amber: 'bg-amber-50 text-amber-600',
  };
  return (
    <Card className="p-4 flex items-center justify-between">
      <div>
        <div className="text-xs font-medium text-slate-500">{label}</div>
        <div className="mt-1 text-2xl font-bold text-slate-900">{value}</div>
      </div>
      <div className={`rounded-xl p-2.5 ${colors[tone]}`}>
        <Icon className="h-5 w-5" />
      </div>
    </Card>
  );
}
