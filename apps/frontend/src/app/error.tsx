'use client';

import React from 'react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">Something went wrong</h2>
        <p className="mt-2 text-xs text-slate-600">{error.message || 'An unexpected UI error occurred.'}</p>
        <div className="mt-5 flex justify-center gap-3">
          <button
            onClick={() => reset()}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Try Again
          </button>
          <Link href="/" className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700">
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
