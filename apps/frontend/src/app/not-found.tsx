import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="text-3xl font-bold text-blue-600">404</div>
        <h1 className="mt-2 text-lg font-bold text-slate-900">Page Not Found</h1>
        <p className="mt-1 text-xs text-slate-500">The requested RouteSphere view does not exist.</p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          Return to Control Tower
        </Link>
      </div>
    </div>
  );
}
