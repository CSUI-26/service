import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { useAuth } from '@/features/auth/useAuth';
import type { AuthUser } from '@/features/auth/types';

function Probe() {
  const { user, loading, hasPermission, hasAnyPermission, hasAdminAccess } = useAuth();
  if (loading) return <div>loading</div>;
  return (
    <div>
      <span data-testid="user-name">{user?.nama ?? 'anon'}</span>
      <span data-testid="has-programs-create">{String(hasPermission('programs:create'))}</span>
      <span data-testid="has-roles-read">{String(hasPermission('roles:read'))}</span>
      <span data-testid="has-any-empty">{String(hasAnyPermission([]))}</span>
      <span data-testid="has-any-programs">
        {String(hasAnyPermission(['programs:create', 'programs:update']))}
      </span>
      <span data-testid="has-admin-access">{String(hasAdminAccess)}</span>
    </div>
  );
}

async function renderWithSession(payload: AuthUser | null, status = 200) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = vi.fn(async () => {
    if (status >= 400 || payload === null) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: status >= 400 ? status : 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ data: payload }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => {
      expect(screen.queryByText('loading')).not.toBeInTheDocument();
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('AuthProvider permission helpers', () => {
  afterEach(() => {
    cleanup();
  });

  it('denies all permissions and admin access when unauthenticated', async () => {
    await renderWithSession(null, 401);
    expect(screen.getByTestId('user-name')).toHaveTextContent('anon');
    expect(screen.getByTestId('has-programs-create')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-empty')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-programs')).toHaveTextContent('false');
    expect(screen.getByTestId('has-admin-access')).toHaveTextContent('false');
  });

  it('denies all permissions and admin access when user is not whitelisted', async () => {
    await renderWithSession({
      nama: 'Guest',
      isWhitelisted: false,
      isSuperAdmin: true,
      roles: [],
      permissions: ['programs:create'],
    });
    expect(screen.getByTestId('has-programs-create')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-empty')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-programs')).toHaveTextContent('false');
    expect(screen.getByTestId('has-admin-access')).toHaveTextContent('false');
  });

  it('evaluates granted permissions accurately for whitelisted members', async () => {
    await renderWithSession({
      nama: 'Program Editor',
      npm: '2606123456',
      isWhitelisted: true,
      isSuperAdmin: false,
      roles: [{ id: 'r1', slug: 'editor', name: 'Editor' }],
      permissions: ['programs:update'],
    });
    expect(screen.getByTestId('has-programs-create')).toHaveTextContent('false');
    expect(screen.getByTestId('has-roles-read')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-empty')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-programs')).toHaveTextContent('true');
    expect(screen.getByTestId('has-admin-access')).toHaveTextContent('true');
  });

  it('grants admin access to super admins while returning false for hasAnyPermission([])', async () => {
    await renderWithSession({
      nama: 'Super Admin',
      npm: '2606888572',
      isWhitelisted: true,
      isSuperAdmin: true,
      roles: [],
      permissions: [],
    });
    expect(screen.getByTestId('has-programs-create')).toHaveTextContent('true');
    expect(screen.getByTestId('has-roles-read')).toHaveTextContent('true');
    expect(screen.getByTestId('has-any-empty')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-programs')).toHaveTextContent('true');
    expect(screen.getByTestId('has-admin-access')).toHaveTextContent('true');
  });

  it('sets hasAdminAccess false for whitelisted user with no permissions and not super admin', async () => {
    await renderWithSession({
      nama: 'Regular Member',
      npm: '2606000001',
      isWhitelisted: true,
      isSuperAdmin: false,
      roles: [],
      permissions: [],
    });
    expect(screen.getByTestId('has-programs-create')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-empty')).toHaveTextContent('false');
    expect(screen.getByTestId('has-any-programs')).toHaveTextContent('false');
    expect(screen.getByTestId('has-admin-access')).toHaveTextContent('false');
  });
});
