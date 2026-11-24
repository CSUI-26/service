import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PERMISSIONS, type MemberAccess, type Permission, type RoleSummary } from '@zenith/shared';
import { toast } from 'sonner';
import type { AuthState } from '@/features/auth/AuthProvider';
import type { AuthUser } from '@/features/auth/types';
import { useAuth } from '@/features/auth/useAuth';
import { rolesApi } from '@/features/roles/api';
import { ApiError } from '@/lib/api';
import { MemberAccessDialog } from './MemberAccessDialog';

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/features/roles/api', () => ({
  rolesApi: {
    getMemberAccess: vi.fn(),
    list: vi.fn(),
    updateMemberAccess: vi.fn(),
  },
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function makeAuthState(overrides: Partial<AuthUser> = {}): AuthState {
  const user: AuthUser = {
    nama: 'Actor User',
    npm: '2606000001',
    isWhitelisted: true,
    isSuperAdmin: true,
    roles: [],
    permissions: [],
    ...overrides,
  };
  return {
    user,
    loading: false,
    error: null,
    login: vi.fn(),
    logout: vi.fn(async () => {}),
    refresh: vi.fn(async () => {}),
    setSessionUser: vi.fn(),
    hasPermission: (p: Permission) => user.isSuperAdmin || user.permissions.includes(p),
    hasAnyPermission: (ps: readonly Permission[]) =>
      user.isSuperAdmin || ps.some((p) => user.permissions.includes(p)),
    hasAdminAccess: true,
  };
}

const sampleRoles: RoleSummary[] = [
  {
    id: 'role-programs',
    slug: 'program-editor',
    name: 'Program Editor',
    description: 'Edits programs',
    permissions: ['programs:create', 'programs:update'],
    memberCount: 2,
    createdAt: 1700000000,
    updatedAt: 1700000000,
  },
  {
    id: 'role-admin-danger',
    slug: 'program-deleter',
    name: 'Program Deleter',
    description: 'Deletes programs',
    permissions: ['programs:delete'],
    memberCount: 1,
    createdAt: 1700000000,
    updatedAt: 1700000000,
  },
];

function makeAccess(overrides: Partial<MemberAccess> = {}): MemberAccess {
  return {
    npm: '2606123456',
    isSuperAdmin: false,
    roleIds: ['role-programs'],
    directPermissions: ['programs:create', 'courses:create'],
    effectivePermissions: ['programs:create', 'programs:update', 'courses:create'],
    ...overrides,
  };
}

describe('MemberAccessDialog', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('fetches member access and roles, displays effective summary, and saves updates', async () => {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue(makeAuthState({ isSuperAdmin: true }));
    vi.mocked(rolesApi.getMemberAccess).mockResolvedValue({
      data: makeAccess({
        roleIds: [],
        directPermissions: ['programs:create'],
        effectivePermissions: ['programs:create'],
      }),
    });
    vi.mocked(rolesApi.list).mockResolvedValue({ data: sampleRoles });
    vi.mocked(rolesApi.updateMemberAccess).mockResolvedValue({
      data: makeAccess(),
    });

    const onOpenChange = vi.fn();
    const onSaved = vi.fn();

    render(
      <MemberAccessDialog
        open
        onOpenChange={onOpenChange}
        member={{ npm: '2606123456', name: 'Budi Santoso' }}
        onSaved={onSaved}
      />,
    );

    expect(await screen.findByText('Budi Santoso')).toBeInTheDocument();
    expect(screen.getByText('2606123456')).toBeInTheDocument();
    expect(rolesApi.getMemberAccess).toHaveBeenCalledWith('2606123456');
    expect(rolesApi.list).toHaveBeenCalledTimes(1);

    // Check "Program Editor" role: adds programs:create and programs:update as inherited,
    // while keeping programs:create in directPermissions (additive).
    const programEditorCheckbox = screen.getByLabelText(/Program Editor/i) as HTMLInputElement;
    await user.click(programEditorCheckbox);
    expect(programEditorCheckbox.checked).toBe(true);

    // Toggle an additional direct permission
    const coursesCreateCheckbox = screen.getByLabelText(/Create Courses/i);
    await user.click(coursesCreateCheckbox);

    // Effective summary should show 3 total permissions
    const effectiveSection = screen.getByRole('region', { name: 'Effective Permissions' });
    expect(
      within(effectiveSection).getByText(`3/${PERMISSIONS.length}`),
    ).toBeInTheDocument();
    expect(within(effectiveSection).getByText('(role + direct)')).toBeInTheDocument();

    // Unchecking role preserves existing direct grant programs:create
    await user.click(programEditorCheckbox);
    expect(within(effectiveSection).getByText(`2/${PERMISSIONS.length}`)).toBeInTheDocument();

    // Re-check role and submit
    await user.click(programEditorCheckbox);
    await user.click(screen.getByRole('button', { name: 'Save access' }));

    await waitFor(() => {
      expect(rolesApi.updateMemberAccess).toHaveBeenCalledWith('2606123456', {
        roleIds: ['role-programs'],
        directPermissions: ['programs:create', 'courses:create'],
      });
    });

    expect(toast.success).toHaveBeenCalledWith('Member access updated');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('locks editing for Super Admin targets when caller is not a Super Admin', async () => {
    vi.mocked(useAuth).mockReturnValue(
      makeAuthState({
        isSuperAdmin: false,
        permissions: ['members:assign_access', 'programs:create', 'programs:update'],
      }),
    );
    vi.mocked(rolesApi.getMemberAccess).mockResolvedValue({
      data: makeAccess({
        isSuperAdmin: true,
        roleIds: [],
        directPermissions: [],
        effectivePermissions: [...PERMISSIONS],
      }),
    });
    vi.mocked(rolesApi.list).mockResolvedValue({ data: sampleRoles });

    render(
      <MemberAccessDialog
        open
        onOpenChange={vi.fn()}
        member={{ npm: '2606999999', name: 'Root Admin' }}
      />,
    );

    expect(await screen.findByText('Super Admin (.env)')).toBeInTheDocument();
    expect(screen.getByText('All permissions (*)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save access' })).toBeDisabled();

    for (const checkbox of screen.getAllByRole('checkbox')) {
      expect(checkbox).toBeDisabled();
    }
  });

  it('disables out-of-scope roles and permissions for non-Super Admin callers', async () => {
    vi.mocked(useAuth).mockReturnValue(
      makeAuthState({
        isSuperAdmin: false,
        permissions: ['members:assign_access', 'programs:create', 'programs:update'],
      }),
    );
    vi.mocked(rolesApi.getMemberAccess).mockResolvedValue({
      data: makeAccess({
        roleIds: [],
        directPermissions: [],
        effectivePermissions: [],
      }),
    });
    vi.mocked(rolesApi.list).mockResolvedValue({ data: sampleRoles });

    render(
      <MemberAccessDialog
        open
        onOpenChange={vi.fn()}
        member={{ npm: '2606123456', name: 'Peer User' }}
      />,
    );

    const allowedRole = await screen.findByLabelText(/Program Editor/i);
    const forbiddenRole = screen.getByLabelText(/Program Deleter/i);

    expect(allowedRole).not.toBeDisabled();
    expect(forbiddenRole).toBeDisabled();

    expect(screen.getByLabelText(/Create Programs/i)).not.toBeDisabled();
    expect(screen.getByLabelText(/Delete Programs/i)).toBeDisabled();
  });

  it('displays ApiError message in an alert banner when saving is rejected', async () => {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue(
      makeAuthState({
        isSuperAdmin: false,
        npm: '2606123456',
        permissions: ['members:assign_access', 'programs:create'],
      }),
    );
    vi.mocked(rolesApi.getMemberAccess).mockResolvedValue({
      data: makeAccess({
        roleIds: [],
        directPermissions: [],
        effectivePermissions: [],
      }),
    });
    vi.mocked(rolesApi.list).mockResolvedValue({ data: sampleRoles });
    vi.mocked(rolesApi.updateMemberAccess).mockRejectedValue(
      new ApiError('Forbidden: cannot modify your own access', 403),
    );

    const onOpenChange = vi.fn();
    render(
      <MemberAccessDialog
        open
        onOpenChange={onOpenChange}
        member={{ npm: '2606123456', name: 'Self User' }}
      />,
    );

    await screen.findByText('Self User');
    await user.click(screen.getByRole('button', { name: 'Save access' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Forbidden: cannot modify your own access');
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('renders load error and retries fetching on click', async () => {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue(makeAuthState({ isSuperAdmin: true }));
    vi.mocked(rolesApi.getMemberAccess)
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ data: makeAccess() });
    vi.mocked(rolesApi.list).mockResolvedValue({ data: sampleRoles });

    render(
      <MemberAccessDialog
        open
        onOpenChange={vi.fn()}
        member={{ npm: '2606123456', name: 'Budi Santoso' }}
      />,
    );

    expect(await screen.findByText('Network error')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Assigned Roles')).toBeInTheDocument();
    expect(rolesApi.getMemberAccess).toHaveBeenCalledTimes(2);
  });
});
