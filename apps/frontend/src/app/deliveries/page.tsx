'use client';

import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Badge, Button, Card, CardHeader, statusTone } from '@/components/ui/Primitives';
import { useToast } from '@/providers/QueryProvider';

export default function DeliveriesPage() {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [failureReason, setFailureReason] = useState('');
  const [uploadedAttachment, setUploadedAttachment] = useState<{
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    storageUrl: string;
  } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const { data: shipments } = useQuery({
    queryKey: ['delivery-shipments'],
    queryFn: async () => (await apiClient.get('/shipments?limit=50')).data,
  });

  const statusMutation = useMutation({
    mutationFn: async (vars: { id: string; status: string }) =>
      (await apiClient.post(`/deliveries/${vars.id}/status`, { status: vars.status, failureReason })).data,
    onSuccess: () => {
      pushToast({ title: 'Delivery status updated', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['delivery-shipments'] });
    },
    onError: (err: unknown) =>
      pushToast({
        title: 'Status update rejected',
        description: (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message,
        variant: 'error',
      }),
  });

  const podMutation = useMutation({
    mutationFn: async () => {
      const signatureData = canvasRef.current?.toDataURL('image/png') ?? 'data:image/png;base64,iVBORw0KGgo=';
      return (
        await apiClient.post(`/deliveries/${selectedId}/proof`, {
          recipientName,
          deliveryNotes,
          signature: { signerName: recipientName, signatureData },
          ...(uploadedAttachment ? { attachments: [uploadedAttachment] } : {}),
        })
      ).data;
    },
    onSuccess: () => {
      pushToast({ title: 'Proof of Delivery & signature saved', variant: 'success' });
      setRecipientName('');
      setDeliveryNotes('');
      setUploadedAttachment(null);
    },
    onError: () => pushToast({ title: 'POD submission failed', variant: 'error' }),
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedId) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiClient.post(`/deliveries/${selectedId}/proof/upload`, {
          fileName: file.name,
          mimeType: file.type || 'image/png',
          contentBase64: String(reader.result),
        });
        setUploadedAttachment(res.data);
        pushToast({ title: `Uploaded ${file.name}`, variant: 'success' });
      } catch {
        pushToast({ title: 'Attachment upload failed', variant: 'error' });
      }
    };
    reader.readAsDataURL(file);
  };

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !canvasRef.current) return;
    drawingRef.current = true;
    const rect = canvasRef.current.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const rect = canvasRef.current.getBoundingClientRect();
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const endDraw = () => {
    drawingRef.current = false;
  };

  return (
    <DashboardShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Deliveries & Proof of Delivery (POD)</h1>
          <p className="text-sm text-slate-500">
            Update active delivery execution milestones, capture recipient signatures, and record POD.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader title="Active & Assigned Deliveries" />
            <div className="divide-y divide-slate-100">
              {(shipments?.data ?? []).map((s: { id: string; trackingNumber: string; status: string; destinationAddress: string }) => (
                <div key={s.id} className="p-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{s.trackingNumber}</span>
                    <Badge tone={statusTone(s.status)}>{s.status}</Badge>
                  </div>
                  <div className="text-xs text-slate-500">{s.destinationAddress}</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_DELIVERY'].map((next) => (
                      <button
                        key={next}
                        onClick={() => statusMutation.mutate({ id: s.id, status: next })}
                        className="rounded border border-slate-200 px-2 py-1 text-[11px] font-medium hover:bg-slate-50"
                      >
                        {next}
                      </button>
                    ))}
                    <button
                      onClick={() => setSelectedId(s.id)}
                      className="rounded bg-blue-50 text-blue-700 px-2 py-1 text-[11px] font-semibold"
                    >
                      Capture POD
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Submit Proof of Delivery" subtitle={selectedId ? `Shipment ID: ${selectedId}` : 'Select a shipment on the left'} />
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Recipient Name</label>
                <input
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Full name of receiver"
                  className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Delivery Notes / Failure Reason</label>
                <input
                  value={deliveryNotes}
                  onChange={(e) => {
                    setDeliveryNotes(e.target.value);
                    setFailureReason(e.target.value);
                  }}
                  placeholder="Left at receiving dock / signed at front desk"
                  className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">Recipient Signature</label>
                  <button
                    type="button"
                    onClick={() => {
                      const ctx = canvasRef.current?.getContext('2d');
                      if (ctx && canvasRef.current) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                    }}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Clear
                  </button>
                </div>
                <canvas
                  ref={canvasRef}
                  width={420}
                  height={140}
                  onMouseDown={startDraw}
                  onMouseMove={draw}
                  onMouseUp={endDraw}
                  onMouseLeave={endDraw}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 cursor-crosshair"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Photo / Document Attachment (PNG/JPEG/PDF)</label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  disabled={!selectedId}
                  onChange={handleFileUpload}
                  className="mt-1 block w-full text-xs text-slate-600"
                />
                {uploadedAttachment ? (
                  <div className="mt-1 text-[11px] text-emerald-700">
                    Attached: {uploadedAttachment.fileName} ({uploadedAttachment.fileSizeBytes} bytes)
                  </div>
                ) : null}
              </div>
              <Button
                disabled={!selectedId || !recipientName || podMutation.isPending}
                onClick={() => podMutation.mutate()}
                className="w-full"
              >
                {podMutation.isPending ? 'Submitting...' : 'Submit Proof of Delivery'}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </DashboardShell>
  );
}
