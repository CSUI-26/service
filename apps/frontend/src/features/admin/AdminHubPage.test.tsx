import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Permission } from '@zenith/shared';
import AdminHubPage from '@/features/admin/AdminHubPage';
import { adminStatsApi } from '@/features/admin/api';
import type { AuthState } from '@/features/auth/AuthProvider';
import type { AuthUser } from '@/features/auth/types';
import { AuthContext } from '@/features/auth/useAuth';

function makeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    nama: 'Test Member',
    npm: '2606123456',
    isWhitelisted: true,
    isSuperAdmin: false,
    roles: [],
    permissions: [],
    ...overrides,
  };
}

function makeAuthState(user: AuthUser): AuthState {
  const hasPermission = (permission: Permission): boolean =>
    Boolean(
      user.isWhitelisted && (user.isSuperAdmin || user.permissions.includes(permission)),
    );
  const hasAnyPermission = (permissions: readonly Permission[]): boolean => {
    if (permissions.length === 0) return false;
    return Boolean(
      user.isWhitelisted &&
        (user.isSuperAdmin || permissions.some((p) => user.permissions.includes(p))),
    );
  };
  const hasAdminAccess = Boolean(
    user.isWhitelisted && (user.isSuperAdmin || user.permissions.length > 0),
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
  };
}

function renderWithAuth(user: AuthUser) {
  return render(
    <AuthContext.Provider value={makeAuthState(user)}>
      <MemoryRouter>
        <AdminHubPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('AdminHubPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders all 8 module cards including Roles & Access for super admin with live SQL stat badges', async () => {
    vi.spyOn(adminStatsApi, 'get').mockResolvedValue({
      data: {
        programs: 4,
        courses: 42,
        members: 120,
        achievements: 18,
        galleryItems: 25,
        activities: 7,
        openContentRequests: 3,
        openFeedbackThreads: 2,
      },
    });

    renderWithAuth(
      makeAuthUser({
        nama: 'Super Admin',
        isSuperAdmin: true,
        permissions: [],
      }),
    );

    expect(await screen.findByText('Study Programs')).toBeInTheDocument();
    expect(screen.getByText('Roles & Access')).toBeInTheDocument();
    expect(screen.getByText('4 programs')).toBeInTheDocument();
    expect(screen.getByText('42 courses')).toBeInTheDocument();
    expect(screen.getByText('120 members')).toBeInTheDocument();
    expect(screen.getByText('18 awards')).toBeInTheDocument();
    expect(screen.getByText('25 items')).toBeInTheDocument();
    expect(screen.getByText('7 activities')).toBeInTheDocument();
    expect(screen.getByText('3 open content, 2 open feedback')).toBeInTheDocument();

    const expectedRoutes = [
      '/programs',
      '/courses',
      '/members',
      '/achievements',
      '/gallery',
      '/activities',
      '/admin/requests',
      '/admin/roles',
    ];
    const links = screen.getAllByRole('link');
    expect(links.map((el) => el.getAttribute('href'))).toEqual(expectedRoutes);

    expect(document.body.textContent).not.toContain('—');
    expect(document.body.textContent).not.toContain('–');
  });

  it('renders only Gallery card with 25 items for a gallery-only member', async () => {
    vi.spyOn(adminStatsApi, 'get').mockResolvedValue({
      data: {
        galleryItems: 25,
      },
    });

    renderWithAuth(
      makeAuthUser({
        nama: 'Gallery Editor',
        permissions: ['gallery:create'],
      }),
    );

    expect(await screen.findByText('Gallery')).toBeInTheDocument();
    expect(screen.getByText('25 items')).toBeInTheDocument();

    expect(screen.queryByText('Members')).not.toBeInTheDocument();
    expect(screen.queryByText('Study Programs')).not.toBeInTheDocument();
    expect(screen.queryByText('Roles & Access')).not.toBeInTheDocument();

    const links = screen.getAllByRole('link');
    expect(links.map((el) => el.getAttribute('href'))).toEqual(['/gallery']);
  });

  it('renders partial inbox metric badge when only content request permissions are held', async () => {
    vi.spyOn(adminStatsApi, 'get').mockResolvedValue({
      data: {
        openContentRequests: 3,
      },
    });

    renderWithAuth(
      makeAuthUser({
        nama: 'Content Triager',
        permissions: ['content_requests:read_all'],
      }),
    );

    expect(await screen.findByText('Requests & Feedback')).toBeInTheDocument();
    expect(screen.getByText('3 open content')).toBeInTheDocument();
    expect(screen.queryByText(/open feedback/)).not.toBeInTheDocument();
  });

  it('renders Roles & Access card without metric badge when stats payload is empty', async () => {
    vi.spyOn(adminStatsApi, 'get').mockResolvedValue({
      data: {},
    });

    renderWithAuth(
      makeAuthUser({
        nama: 'Role Auditor',
        permissions: ['roles:read'],
      }),
    );

    expect(await screen.findByText('Roles & Access')).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.map((el) => el.getAttribute('href'))).toEqual(['/admin/roles']);
  });

  it('renders EmptyState when user holds permissions without an admin hub module card', async () => {
    vi.spyOn(adminStatsApi, 'get').mockResolvedValue({
      data: {},
    });

    renderWithAuth(
      makeAuthUser({
        nama: 'Audit Reader',
        permissions: ['rbac_audit:read'],
      }),
    );

    expect(await screen.findByText('No admin modules available')).toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('renders ListState error and recovers on retry', async () => {
    const user = userEvent.setup();
    const spy = vi
      .spyOn(adminStatsApi, 'get')
      .mockRejectedValueOnce(new Error('Stats service unavailable'))
      .mockResolvedValueOnce({
        data: {
          programs: 2,
          courses: 10,
          members: 50,
          achievements: 5,
          galleryItems: 8,
          activities: 3,
          openContentRequests: 1,
          openFeedbackThreads: 0,
        },
      });

    renderWithAuth(
      makeAuthUser({
        nama: 'Super Admin',
        isSuperAdmin: true,
      }),
    );

    expect(await screen.findByText('Stats service unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('2 programs')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
