import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import LoginPage from '../src/app/login/page';
import { Badge, statusTone } from '../src/components/ui/Primitives';
import { QueryProvider } from '../src/providers/QueryProvider';

const mockLogin = vi.fn();

vi.mock('../src/providers/AuthProvider', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    login: mockLogin,
    register: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));

describe('RouteSphere Frontend UI', () => {
  it('renders login form, validates inputs, and fills demo credentials', async () => {
    mockLogin.mockResolvedValueOnce({ id: 'u1', firstName: 'Marcus', role: 'DISPATCHER' });
    render(
      <QueryProvider>
        <LoginPage />
      </QueryProvider>
    );

    expect(screen.getByText('Sign in to RouteSphere')).toBeInTheDocument();

    // Demo button fills Dispatcher credentials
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

  it('maps operational statuses to semantic Badge tones', () => {
    expect(statusTone('DELIVERED')).toBe('green');
    expect(statusTone('IN_TRANSIT')).toBe('blue');
    expect(statusTone('CANCELLED')).toBe('red');
    render(<Badge tone={statusTone('DELIVERED')}>DELIVERED</Badge>);
    expect(screen.getByText('DELIVERED')).toBeInTheDocument();
  });
});
