'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button, Card, CardHeader } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';

const createShipmentFormSchema = z.object({
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
  originAddress: z.string().min(3),
  originLat: z.coerce.number().min(-90).max(90),
  originLng: z.coerce.number().min(-180).max(180),
  destinationAddress: z.string().min(3),
  destinationLat: z.coerce.number().min(-90).max(90),
  destinationLng: z.coerce.number().min(-180).max(180),
  itemSku: z.string().min(1),
  itemDesc: z.string().min(1),
  weightKg: z.coerce.number().positive(),
  volumeM3: z.coerce.number().positive(),
  notes: z.string().optional(),
});

type FormValues = z.infer<typeof createShipmentFormSchema>;

export default function NewShipmentPage() {
  const router = useRouter();
  const { pushToast } = useToast();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(createShipmentFormSchema),
    defaultValues: {
      priority: 'NORMAL',
      originAddress: '1200 W Fulton Market, Chicago, IL',
      originLat: 41.8868,
      originLng: -87.6572,
      destinationAddress: '400 E Erie St, Milwaukee, WI',
      destinationLat: 43.0306,
      destinationLng: -87.9056,
      itemSku: 'SKU-STD-100',
      itemDesc: 'Palletized Freight',
      weightKg: 250,
      volumeM3: 2.0,
    },
  });

  const onSubmit = async (v: FormValues) => {
    setErrorMsg(null);
    const now = Date.now();
    try {
      const res = await apiClient.post('/shipments', {
        priority: v.priority,
        originAddress: v.originAddress,
        originLat: v.originLat,
        originLng: v.originLng,
        destinationAddress: v.destinationAddress,
        destinationLat: v.destinationLat,
        destinationLng: v.destinationLng,
        scheduledPickupAt: new Date(now + 30 * 60 * 1000).toISOString(),
        scheduledDeliveryAt: new Date(now + 6 * 3600 * 1000).toISOString(),
        notes: v.notes,
        items: [{ sku: v.itemSku, description: v.itemDesc, quantity: 1, weightKg: v.weightKg, volumeM3: v.volumeM3 }],
      });
      pushToast({ title: `Shipment ${res.data.trackingNumber} created`, variant: 'success' });
      router.push(`/shipments/${res.data.id}`);
    } catch (err: unknown) {
      setErrorMsg(
        (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ||
          'Failed to create shipment'
      );
    }
  };

  return (
    <DashboardShell>
      <div className="max-w-3xl space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">Create Shipment</h1>
        <Card>
          <CardHeader title="Origin, Destination & Cargo Details" subtitle="Validates stops and cargo dimensions" />
          <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
            {errorMsg ? <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{errorMsg}</div> : null}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Origin Address</label>
                <input {...register('originAddress')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
                {errors.originAddress ? <p className="text-xs text-red-600">{errors.originAddress.message}</p> : null}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Priority</label>
                <select {...register('priority')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm bg-white">
                  <option value="LOW">LOW</option>
                  <option value="NORMAL">NORMAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="URGENT">URGENT</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Origin Lat</label>
                <input type="number" step="any" {...register('originLat')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Origin Lng</label>
                <input type="number" step="any" {...register('originLng')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">Destination Address</label>
                <input {...register('destinationAddress')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Destination Lat</label>
                <input type="number" step="any" {...register('destinationLat')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Destination Lng</label>
                <input type="number" step="any" {...register('destinationLng')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">SKU</label>
                <input {...register('itemSku')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Cargo Description</label>
                <input {...register('itemDesc')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Weight (kg)</label>
                <input type="number" step="any" {...register('weightKg')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Volume (m³)</label>
                <input type="number" step="any" {...register('volumeM3')} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Handling Notes</label>
              <textarea {...register('notes')} rows={2} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => router.back()}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Creating...' : 'Create Shipment'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </DashboardShell>
  );
}
