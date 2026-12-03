'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Card, CardHeader } from '@/components/ui/Primitives';
import { useAuth } from '@/providers/AuthProvider';

export default function SettingsPage() {
  const { user } = useAuth();
  const isStaff = user && ['FLEET_ADMIN', 'DISPATCHER'].includes(user.role);

  const { data: integrations } = useQuery({
    queryKey: ['integration-status'],
    queryFn: async () => (await apiClient.get('/integrations/status')).data,
    enabled: Boolean(isStaff),
  });

  const { data: readiness } = useQuery({
    queryKey: ['system-readiness'],
    queryFn: async () => (await apiClient.get('/ready')).data,
  });

  return (
    <DashboardShell>
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">User & Platform Settings</h1>
          <p className="text-sm text-slate-500">Account identity, service readiness, and integration adapter status.</p>
        </div>

        <Card>
          <CardHeader title="Profile & Role" />
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500">Name</div>
              <div className="font-semibold">
                {user?.firstName} {user?.lastName}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Email</div>
              <div className="font-semibold">{user?.email}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Assigned Role</div>
              <Badge tone="indigo">{user?.role}</Badge>
            </div>
          </div>
        </Card>

        {readiness ? (
          <Card>
            <CardHeader title="Service Health & Dependencies" />
            <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {Object.entries(readiness.dependencies ?? {}).map(([dep, state]) => (
                <div key={dep} className="rounded-lg border p-3">
                  <div className="font-semibold capitalize">{dep}</div>
                  <Badge tone={state === 'up' ? 'green' : 'red'}>{String(state).toUpperCase()}</Badge>
                </div>
              ))}
            </div>
          </Card>
        ) : null}

        {integrations ? (
          <Card>
            <CardHeader title="External Integration Adapters" subtitle="Explicit distinction between mock/sandbox and live providers" />
            <div className="p-5 space-y-3 text-xs">
              {Object.entries(integrations).map(([name, info]) => {
                const typed = info as { mode: string; productionConnected: boolean; circuitState: string };
                return (
                  <div key={name} className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <div className="font-semibold">{name}</div>
                      <div className="text-slate-500">Circuit: {typed.circuitState}</div>
                    </div>
                    <Badge tone={typed.productionConnected ? 'green' : 'amber'}>
                      {typed.mode.toUpperCase()} ({typed.productionConnected ? 'LIVE' : 'SIMULATED'})
                    </Badge>
                  </div>
                );
              })}
            </div>
          </Card>
        ) : null}
      </div>
    </DashboardShell>
  );
}
