import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { Permission } from '@zenith/shared';
import { AppHeader } from '@/components/layout/AppHeader';
import { AuthProvider, type AuthState } from '@/features/auth/AuthProvider';
import AuthCallbackPage from '@/features/auth/AuthCallbackPage';
import { PermissionRoute } from '@/features/auth/PermissionRoute';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import type { AuthUser } from '@/features/auth/types';
import { useAuth } from '@/features/auth/useAuth';

const actualUseAuthRef = vi.hoisted(() => ({ current: null as null | typeof useAuth }));

vi.mock('@/features/auth/useAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth/useAuth')>();
  actualUseAuthRef.current = actual.useAuth;
  return {
    ...actual,
    useAuth: vi.fn(),
  };
});

function makeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    nama: 'Test User',
    npm: '2606123456',
    isWhitelisted: true,
    isSuperAdmin: false,
    roles: [],
    permissions: [],
    ...overrides,
  };
}

function makeAuthState(user: AuthUser | null, overrides: Partial<AuthState> = {}): AuthState {
  const hasPermission = (permission: Permission): boolean =>
    Boolean(
      user?.isWhitelisted &&
        (user.isSuperAdmin || user.permissions.includes(permission)),
    );
  const hasAnyPermission = (permissions: readonly Permission[]): boolean => {
    if (permissions.length === 0) return false;
    return Boolean(
      user?.isWhitelisted &&
        (user.isSuperAdmin || permissions.some((p) => user.permissions.includes(p))),
    );
  };
  const hasAdminAccess = Boolean(
    user?.isWhitelisted && (user.isSuperAdmin || user.permissions.length > 0),
  );

  return {
    user,
    loading: false,
    error: null,
    login: vi.fn(),
    logout: vi.fn(async () => {}),
    refresh: vi.fn(async () => {}),
    setSessionUser: vi.fn(),
    hasPermission,
    hasAnyPermission,
    hasAdminAccess,
    ...overrides,
  };
}

describe('PermissionRoute & auth navigation guards', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('allows super admin on /admin without breadcrumb and on anyOf/allOf sub-routes with Back to Admin Hub', () => {
    const superAdmin = makeAuthUser({
      nama: 'Super Admin',
      isSuperAdmin: true,
      roles: [],
      permissions: [],
    });
    vi.mocked(useAuth).mockReturnValue(makeAuthState(superAdmin));

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <PermissionRoute>
          <div>admin hub content</div>
        </PermissionRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('admin hub content')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /back to admin hub/i })).not.toBeInTheDocument();

    cleanup();
    render(
      <MemoryRouter initialEntries={['/programs']}>
        <PermissionRoute anyOf={['programs:create', 'programs:update', 'programs:delete']}>
          <div>programs page</div>
        </PermissionRoute>
      </MemoryRouter>,
    );
    const backLink = screen.getByRole('link', { name: /back to admin hub/i });
    expect(backLink).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('navigation', { name: 'Admin navigation' })).toContainElement(backLink);
    expect(screen.getByText('programs page')).toBeInTheDocument();

    cleanup();
    render(
      <MemoryRouter initialEntries={['/admin/roles']}>
        <PermissionRoute allOf={['roles:read', 'roles:update']}>
          <div>roles management</div>
        </PermissionRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('roles management')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to admin hub/i })).toHaveAttribute('href', '/admin');
  });

  it('allows member with gallery:create on /gallery with Back to Admin Hub and redirects on /members', () => {
    const galleryEditor = makeAuthUser({
      nama: 'Gallery Editor',
      isSuperAdmin: false,
      roles: [{ id: 'role-gallery', slug: 'gallery-editor', name: 'Gallery Editor' }],
      permissions: ['gallery:create'],
    });
    vi.mocked(useAuth).mockReturnValue(makeAuthState(galleryEditor));

    render(
      <MemoryRouter initialEntries={['/gallery']}>
        <Routes>
          <Route
            path="/gallery"
            element={
              <PermissionRoute anyOf={['gallery:create', 'gallery:update', 'gallery:delete']}>
                <div>gallery content</div>
              </PermissionRoute>
            }
          />
          <Route path="/my-profile" element={<div>my profile page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('gallery content')).toBeInTheDocument();
    const backLink = screen.getByRole('link', { name: /back to admin hub/i });
    expect(backLink).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('navigation', { name: 'Admin navigation' })).toContainElement(backLink);

    cleanup();
    render(
      <MemoryRouter initialEntries={['/members']}>
        <Routes>
          <Route
            path="/members"
            element={
              <PermissionRoute
                anyOf={[
                  'members:create',
                  'members:update',
                  'members:delete',
                  'members:read_pii',
                  'members:assign_access',
                ]}
              >
                <div>members content</div>
              </PermissionRoute>
            }
          />
          <Route path="/my-profile" element={<div>my profile page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText('members content')).not.toBeInTheDocument();
    expect(screen.getByText('my profile page')).toBeInTheDocument();

    cleanup();
    render(
      <MemoryRouter initialEntries={['/gallery']}>
        <Routes>
          <Route
            path="/gallery"
            element={
              <PermissionRoute allOf={['gallery:create', 'gallery:delete']}>
                <div>gallery delete content</div>
              </PermissionRoute>
            }
          />
          <Route path="/my-profile" element={<div>my profile page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText('gallery delete content')).not.toBeInTheDocument();
    expect(screen.getByText('my profile page')).toBeInTheDocument();
  });

  it('redirects member with zero permissions from /admin to /my-profile', () => {
    const regularMember = makeAuthUser({
      nama: 'Regular Member',
      isSuperAdmin: false,
      roles: [],
      permissions: [],
    });
    vi.mocked(useAuth).mockReturnValue(makeAuthState(regularMember));

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route
            path="/admin"
            element={
              <PermissionRoute>
                <div>admin hub content</div>
              </PermissionRoute>
            }
          />
          <Route path="/my-profile" element={<div>my profile page</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText('admin hub content')).not.toBeInTheDocument();
    expect(screen.getByText('my profile page')).toBeInTheDocument();
  });

  it('renders Admin Hub in AppHeader menu when hasAdminAccess is true and hides it when false', async () => {
    const user = userEvent.setup();

    const memberWithAccess = makeAuthUser({
      nama: 'Content Editor',
      roles: [{ id: 'role-gallery', slug: 'gallery-editor', name: 'Gallery Editor' }],
      permissions: ['gallery:create'],
    });
    vi.mocked(useAuth).mockReturnValue(makeAuthState(memberWithAccess));

    render(
      <MemoryRouter initialEntries={['/my-profile']}>
        <AppHeader />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: /profilku/i }));
    const adminHubLink = await screen.findByRole('menuitem', { name: /admin hub/i });
    expect(adminHubLink).toHaveAttribute('href', '/admin');

    cleanup();
    const memberWithoutAccess = makeAuthUser({
      nama: 'Regular Member',
      roles: [],
      permissions: [],
    });
    vi.mocked(useAuth).mockReturnValue(makeAuthState(memberWithoutAccess));

    render(
      <MemoryRouter initialEntries={['/my-profile']}>
        <AppHeader />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: /profilku/i }));
    await screen.findByRole('menuitem', { name: /profilku/i });
    expect(screen.queryByRole('menuitem', { name: /admin hub/i })).not.toBeInTheDocument();
  });

  it('does not redirect back to /login when initial /auth/me fails slower than /auth/callback on mobile', async () => {
    vi.mocked(useAuth).mockImplementation(() => actualUseAuthRef.current!());
    window.history.replaceState({}, '', '/auth/callback?ticket=ST-MOBILE-1');
    sessionStorage.clear();

    let cookieSet = false;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/auth/callback')) {
        await new Promise((r) => setTimeout(r, 360));
        cookieSet = true;
        return new Response(
          JSON.stringify({
            data: {
              success: true,
              redirect: '/',
              user: {
                nama: 'Mobile User',
                npm: '2606888572',
                isWhitelisted: true,
                isSuperAdmin: true,
                roles: [],
                permissions: [],
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/auth/me')) {
        const hasCookieAtRequestStart = cookieSet;
        if (!hasCookieAtRequestStart) {
          await new Promise((r) => setTimeout(r, 40));
          return new Response(JSON.stringify({ error: 'Unauthorized' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            data: {
              nama: 'Mobile User',
              npm: '2606888572',
              isWhitelisted: true,
              isSuperAdmin: true,
              roles: [],
              permissions: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      render(
        <AuthProvider>
          <MemoryRouter initialEntries={['/auth/callback?ticket=ST-MOBILE-1']}>
            <Routes>
              <Route path="/login" element={<div>login page</div>} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <div>protected dashboard</div>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthProvider>,
      );

      await waitFor(
        () => {
          expect(screen.getByText('protected dashboard')).toBeInTheDocument();
        },
        { timeout: 2500 },
      );
      expect(screen.queryByText('login page')).not.toBeInTheDocument();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
