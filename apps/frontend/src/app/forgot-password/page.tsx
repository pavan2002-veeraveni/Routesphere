'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/apiClient';
import { Button } from '@/components/ui/Primitives';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [sandboxToken, setSandboxToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiClient.post('/auth/forgot-password', { email });
      setResultMsg(res.data.message);
      setSandboxToken(res.data.sandboxResetToken ?? null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-white p-8 shadow-2xl">
        <h1 className="text-xl font-bold text-slate-900">Reset Password</h1>
        <p className="mt-1 text-xs text-slate-500">Enter your account email to request a password reset token.</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@routesphere.local"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? 'Sending...' : 'Request Reset Token'}
          </Button>
        </form>

        {resultMsg ? (
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
            <div>{resultMsg}</div>
            {sandboxToken ? (
              <div className="mt-2 font-mono break-all">
                Sandbox Token: {sandboxToken}{' '}
                <Link href={`/reset-password?token=${sandboxToken}`} className="underline font-semibold">
                  Use token now
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        <p className="mt-5 text-center text-xs text-slate-500">
          <Link href="/login" className="text-blue-600 hover:underline">
            Back to Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
