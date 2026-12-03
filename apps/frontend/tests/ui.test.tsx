import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '../src/app/login/page';
import NewShipmentPage from '../src/app/shipments/new/page';
import { DashboardShell } from '../src/components/layout/DashboardShell';
import { Badge, statusTone } from '../src/components/ui/Primitives';
import { QueryProvider } from '../src/providers/QueryProvider';

const mockLogin = vi.fn();
const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
let currentMockUser: {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: 'FLEET_ADMIN' | 'DISPATCHER' | 'DRIVER' | 'WAREHOUSE_OPERATOR' | 'CUSTOMER';
} | null = null;

vi.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => ({
    user: currentMockUser,
    loading: false,
    login: mockLogin,
    register: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    refreshUser: vi.fn(),
  }),
}));

vi.mock('../src/lib/apiClient', () => ({
  apiClient: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
    patch: vi.fn(),
  },
}));

describe('RouteSphere Frontend UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentMockUser = null;
    mockApiGet.mockResolvedValue({ data: { unreadCount: 2, data: [] } });
  });

  it('renders login form, validates inputs, and fills demo credentials', async () => {
    mockLogin.mockResolvedValueOnce({ id: 'u1', firstName: 'Marcus', role: 'DISPATCHER' });
    render(
      <QueryProvider>
        <LoginPage />
      </QueryProvider>
    );

    expect(screen.getByText('Sign in to RouteSphere')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dispatcher' }));
    const emailInput = screen.getByLabelText('Email Address') as HTMLInputElement;
    expect(emailInput.value).toBe('dispatcher@routesphere.local');

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('dispatcher@routesphere.local', 'Password123!');
    });
  });

  it('displays validation errors when submitting empty login form', async () => {
    render(
      <QueryProvider>
        <LoginPage />
      </QueryProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    await waitFor(() => {
      expect(screen.getByText('Valid email required')).toBeInTheDocument();
    });
  });

  it('enforces role-based navigation visibility in DashboardShell', async () => {
    currentMockUser = {
      id: 'c1',
      firstName: 'Sarah',
      lastName: 'Jenkins',
      email: 'customer@routesphere.local',
      role: 'CUSTOMER',
    };
    const { rerender } = render(
      <QueryProvider>
        <DashboardShell>
          <div>Customer Content</div>
        </DashboardShell>
      </QueryProvider>
    );

    expect(screen.getByText('Shipments')).toBeInTheDocument();
    expect(screen.queryByText('Dispatch Board')).not.toBeInTheDocument();
    expect(screen.queryByText('Users & Roles')).not.toBeInTheDocument();

    currentMockUser = {
      id: 'a1',
      firstName: 'Elena',
      lastName: 'Vance',
      email: 'admin@routesphere.local',
      role: 'FLEET_ADMIN',
    };
    rerender(
      <QueryProvider>
        <DashboardShell>
          <div>Admin Content</div>
        </DashboardShell>
      </QueryProvider>
    );

    expect(screen.getByText('Dispatch Board')).toBeInTheDocument();
    expect(screen.getByText('Users & Roles')).toBeInTheDocument();
  });

  it('submits NewShipmentPage form to /shipments API', async () => {
    currentMockUser = {
      id: 'd1',
      firstName: 'Marcus',
      lastName: 'Chen',
      email: 'dispatcher@routesphere.local',
      role: 'DISPATCHER',
    };
    mockApiPost.mockResolvedValueOnce({ data: { id: 'ship-99', trackingNumber: 'RS-2026-0099' } });

    render(
      <QueryProvider>
        <NewShipmentPage />
      </QueryProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create Shipment' }));
    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/shipments', expect.objectContaining({ priority: 'NORMAL' }));
    });
  });

  it('maps operational statuses to semantic Badge tones', () => {
    expect(statusTone('DELIVERED')).toBe('green');
    expect(statusTone('IN_TRANSIT')).toBe('blue');
    expect(statusTone('CANCELLED')).toBe('red');
    render(<Badge tone={statusTone('DELIVERED')}>DELIVERED</Badge>);
    expect(screen.getByText('DELIVERED')).toBeInTheDocument();
  });
});
