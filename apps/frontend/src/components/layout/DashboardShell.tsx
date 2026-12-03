'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  ChevronRight,
  ClipboardCheck,
  Compass,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Route as RouteIcon,
  Settings,
  Truck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { RoleName } from '@routesphere/shared-types';
import { apiClient } from '@/lib/apiClient';
import { useAuth } from '@/providers/AuthProvider';
import { Badge } from '@/components/ui/Primitives';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: RoleName[];
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['FLEET_ADMIN', 'DISPATCHER', 'DRIVER', 'WAREHOUSE_OPERATOR', 'CUSTOMER'] },
  { href: '/shipments', label: 'Shipments', icon: Package, roles: ['FLEET_ADMIN', 'DISPATCHER', 'DRIVER', 'WAREHOUSE_OPERATOR', 'CUSTOMER'] },
  { href: '/dispatch', label: 'Dispatch Board', icon: Compass, roles: ['FLEET_ADMIN', 'DISPATCHER'] },
  { href: '/routes', label: 'Routes & Optimizer', icon: RouteIcon, roles: ['FLEET_ADMIN', 'DISPATCHER'] },
  { href: '/tracking', label: 'Live Tracking', icon: MapPin, roles: ['FLEET_ADMIN', 'DISPATCHER', 'DRIVER', 'CUSTOMER'] },
  { href: '/deliveries', label: 'Deliveries & POD', icon: ClipboardCheck, roles: ['FLEET_ADMIN', 'DISPATCHER', 'DRIVER'] },
  { href: '/fleet', label: 'Fleet Vehicles', icon: Truck, roles: ['FLEET_ADMIN', 'DISPATCHER'] },
  { href: '/drivers', label: 'Drivers', icon: Users, roles: ['FLEET_ADMIN', 'DISPATCHER'] },
  { href: '/warehouses', label: 'Warehouses', icon: Boxes, roles: ['FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR'] },
  { href: '/maintenance', label: 'Maintenance', icon: Wrench, roles: ['FLEET_ADMIN', 'DISPATCHER'] },
  { href: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['FLEET_ADMIN', 'DISPATCHER', 'WAREHOUSE_OPERATOR'] },
  { href: '/users', label: 'Users & Roles', icon: Users, roles: ['FLEET_ADMIN'] },
  { href: '/notifications', label: 'Notifications', icon: Bell, roles: ['FLEET_ADMIN', 'DISPATCHER', 'DRIVER', 'WAREHOUSE_OPERATOR', 'CUSTOMER'] },
  { href: '/settings', label: 'Settings', icon: Settings, roles: ['FLEET_ADMIN', 'DISPATCHER', 'DRIVER', 'WAREHOUSE_OPERATOR', 'CUSTOMER'] },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const { data: notifData } = useQuery({
    queryKey: ['notifications-badge'],
    queryFn: async () => (await apiClient.get<{ unreadCount: number }>('/notifications')).data,
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-sm font-medium text-slate-600">Loading RouteSphere workspace...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <Activity className="mx-auto h-10 w-10 text-blue-600" />
          <h1 className="mt-4 text-xl font-bold text-slate-900">RouteSphere</h1>
          <p className="mt-2 text-sm text-slate-600">Sign in to access fleet, dispatch, and live tracking operations.</p>
          <Link
            href="/login"
            className="mt-6 inline-flex w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Go to Sign In
          </Link>
        </div>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const segments = pathname.split('/').filter(Boolean);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (globalSearch.trim()) {
      router.push(`/shipments?search=${encodeURIComponent(globalSearch.trim())}`);
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-slate-200 bg-slate-950 text-slate-100">
        <div className="flex h-16 items-center gap-2.5 px-5 border-b border-slate-800">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white font-bold">
            RS
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">RouteSphere</div>
            <div className="text-[11px] text-slate-400">Logistics Control Tower</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Primary Navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-slate-800 p-4">
          <div className="text-xs font-medium text-white">
            {user.firstName} {user.lastName}
          </div>
          <div className="mt-1">
            <Badge tone="indigo">{user.role}</Badge>
          </div>
          <button
            onClick={() => void logout().then(() => router.push('/login'))}
            className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col bg-slate-950 text-slate-100">
            <div className="flex h-16 items-center justify-between px-5 border-b border-slate-800">
              <span className="font-bold">RouteSphere</span>
              <button onClick={() => setMobileOpen(false)} aria-label="Close navigation">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${
                      active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
              <Link href="/" className="hover:text-slate-900">
                Home
              </Link>
              {segments.map((seg, idx) => (
                <React.Fragment key={seg + idx}>
                  <ChevronRight className="h-3.5 w-3.5" />
                  <span className="capitalize text-slate-800 font-medium">{seg}</span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <form onSubmit={handleSearchSubmit} className="hidden md:block">
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search tracking # or address..."
                className="w-64 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </form>

            <Link
              href="/notifications"
              className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {(notifData?.unreadCount ?? 0) > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {notifData?.unreadCount}
                </span>
              ) : null}
            </Link>

            <Link
              href="/settings"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-100 text-blue-700 font-semibold">
                {user.firstName[0]}
                {user.lastName[0]}
              </span>
              <span className="hidden sm:inline">{user.firstName}</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
