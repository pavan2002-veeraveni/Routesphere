'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';

export default function NotificationsPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => (await apiClient.get('/notifications')).data,
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => (await apiClient.patch(`/notifications/${id}/read`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      void qc.invalidateQueries({ queryKey: ['notifications-badge'] });
    },
  });

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-500">Delivery confirmations, dispatch updates, and delay alerts.</p>
        </div>

        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : !data?.data?.length ? (
          <EmptyState title="No notifications" description="You are all caught up." />
        ) : (
          <Card className="divide-y divide-slate-100">
            {data.data.map((n: { id: string; title: string; message: string; isRead: boolean; createdAt: string }) => (
              <div key={n.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900">{n.title}</span>
                    {!n.isRead ? <Badge tone="blue">Unread</Badge> : null}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">{n.message}</div>
                  <div className="text-[11px] text-slate-400 mt-1">{new Date(n.createdAt).toLocaleString()}</div>
                </div>
                {!n.isRead ? (
                  <Button size="sm" variant="outline" onClick={() => markReadMutation.mutate(n.id)}>
                    Mark Read
                  </Button>
                ) : null}
              </div>
            ))}
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}
