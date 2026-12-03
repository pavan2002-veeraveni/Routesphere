'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RoleName } from '@routesphere/shared-types';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, Skeleton } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';

const ROLES: RoleName[] = ['FLEET_ADMIN', 'DISPATCHER', 'DRIVER', 'WAREHOUSE_OPERATOR', 'CUSTOMER'];

export default function UsersPage() {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: 'Password123!',
    role: 'DISPATCHER' as RoleName,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['admin-users', search],
    queryFn: async () => (await apiClient.get(`/users?limit=50${search ? `&search=${encodeURIComponent(search)}` : ''}`)).data,
  });

  const createMutation = useMutation({
    mutationFn: async () => (await apiClient.post('/users', form)).data,
    onSuccess: () => {
      pushToast({ title: 'User created', variant: 'success' });
      setForm({ firstName: '', lastName: '', email: '', password: 'Password123!', role: 'DISPATCHER' });
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err: unknown) =>
      pushToast({
        title: 'User creation failed',
        description: (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message,
        variant: 'error',
      }),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async (vars: { id: string; isActive: boolean }) =>
      (await apiClient.patch(`/users/${vars.id}`, { isActive: vars.isActive })).data,
    onSuccess: () => {
      pushToast({ title: 'User status updated', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">User & Role Administration</h1>
          <p className="text-sm text-slate-500">Manage RouteSphere accounts, roles, and access status (FLEET_ADMIN only).</p>
        </div>

        <Card>
          <CardHeader title="Provision User Account" />
          <div className="p-5 grid grid-cols-1 sm:grid-cols-5 gap-3">
            <input
              placeholder="First name"
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
            />
            <input
              placeholder="Last name"
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
            />
            <input
              type="email"
              placeholder="Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="rounded-lg border px-3 py-2 text-sm"
            />
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as RoleName })}
              className="rounded-lg border px-3 py-2 text-sm bg-white"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <Button
              disabled={!form.firstName || !form.lastName || !form.email || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Create User
            </Button>
          </div>
        </Card>

        <Card className="p-4">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search users by name or email..."
            className="w-full rounded-lg border px-3 py-2 text-sm"
          />
        </Card>

        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.data ?? []).map(
                  (u: { id: string; firstName: string; lastName: string; email: string; role: string; isActive: boolean }) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-medium">
                        {u.firstName} {u.lastName}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{u.email}</td>
                      <td className="px-4 py-3">
                        <Badge tone="indigo">{u.role}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => toggleActiveMutation.mutate({ id: u.id, isActive: !u.isActive })}
                        >
                          {u.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}
