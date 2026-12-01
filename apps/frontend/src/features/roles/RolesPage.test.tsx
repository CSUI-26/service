import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Permission, RoleDetail, RoleSummary } from '@zenith/shared';
import type { AuthState } from '@/features/auth/AuthProvider';
import type { AuthUser } from '@/features/auth/types';
import { AuthContext } from '@/features/auth/useAuth';
import { rolesApi } from '@/features/roles/api';
import RolesPage from '@/features/roles/RolesPage';
import { ApiError } from '@/lib/api';

const GALLERY_ROLE: RoleSummary = {
  id: 'role-gallery',
  slug: 'gallery-editor',
  name: 'Gallery Editor',
  description: 'Manages gallery uploads',
  permissions: ['gallery:create'],
  memberCount: 3,
  createdAt: 1700000000,
  updatedAt: 1700000000,
};

const COURSE_ADMIN_ROLE: RoleSummary = {
  id: 'role-courses',
  slug: 'course-curator',
  name: 'Course Curator',
  description: 'Manages study program courses',
  permissions: ['courses:create', 'courses:update', 'courses:delete'],
  memberCount: 7,
  createdAt: 1700000100,
  updatedAt: 1700000100,
};

function makeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    nama: 'Super Admin',
    npm: '2606123456',
    isWhitelisted: true,
    isSuperAdmin: true,
    roles: [],
    permissions: [],
    ...overrides,
  };
}

function makeAuthState(user: AuthUser): AuthState {
  const hasPermission = (permission: Permission): boolean =>
    Boolean(user.isWhitelisted && (user.isSuperAdmin || user.permissions.includes(permission)));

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

function renderRolesPage(user: AuthUser) {
  return render(
    <AuthContext.Provider value={makeAuthState(user)}>
      <RolesPage />
    </AuthContext.Provider>,
  );
}

describe('RolesPage', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders role table with role names, slugs, permission counts, and member counts', async () => {
    vi.spyOn(rolesApi, 'list').mockResolvedValue({
      data: [GALLERY_ROLE, COURSE_ADMIN_ROLE],
    });

    renderRolesPage(makeAuthUser({ isSuperAdmin: true }));

    expect(await screen.findByText('Gallery Editor')).toBeInTheDocument();

    const galleryRow = screen.getByText('Gallery Editor').closest('tr');
    expect(galleryRow).not.toBeNull();
    expect(within(galleryRow!).getByText('gallery-editor')).toBeInTheDocument();
    expect(within(galleryRow!).getByText('1')).toBeInTheDocument();
    expect(within(galleryRow!).getByText('3')).toBeInTheDocument();

    const courseRow = screen.getByText('Course Curator').closest('tr');
    expect(courseRow).not.toBeNull();
    expect(within(courseRow!).getByText('course-curator')).toBeInTheDocument();
    expect(within(courseRow!).getByText('3')).toBeInTheDocument();
    expect(within(courseRow!).getByText('7')).toBeInTheDocument();

    expect(screen.getByRole('tab', { name: 'Audit Log' })).toBeInTheDocument();
  });

  it('creates a custom role via RoleFormDialog and PermissionMatrix and submits via rolesApi.create', async () => {
    const user = userEvent.setup();
    const createdRole: RoleDetail = {
      id: 'role-media',
      slug: 'media-manager',
      name: 'Media Manager',
      description: 'Handles gallery and activities',
      permissions: ['gallery:create', 'activities:create'],
      memberCount: 0,
      createdAt: 1700000200,
      updatedAt: 1700000200,
      members: [],
    };

    vi.spyOn(rolesApi, 'list')
      .mockResolvedValueOnce({ data: [GALLERY_ROLE] })
      .mockResolvedValueOnce({ data: [GALLERY_ROLE, createdRole] });
    const createSpy = vi.spyOn(rolesApi, 'create').mockResolvedValue({ data: createdRole });

    renderRolesPage(makeAuthUser({ isSuperAdmin: true }));
    await screen.findByText('Gallery Editor');

    await user.click(screen.getByRole('button', { name: 'Create role' }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Role name'), 'Media Manager');
    await user.type(within(dialog).getByLabelText('Description'), 'Handles gallery and activities');
    await user.click(within(dialog).getByLabelText(/Create Gallery Items/i));
    await user.click(within(dialog).getByLabelText(/Create Activities/i));
    await user.click(within(dialog).getByRole('button', { name: 'Create role' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        name: 'Media Manager',
        slug: 'media-manager',
        description: 'Handles gallery and activities',
        permissions: ['gallery:create', 'activities:create'],
      });
    });

    expect(await screen.findByText('Media Manager')).toBeInTheDocument();
  });

  it('keeps ConfirmDialog open on 409 delete-in-use, shows force-unassign warning, and retries with force=true', async () => {
    const user = userEvent.setup();

    vi.spyOn(rolesApi, 'list')
      .mockResolvedValueOnce({ data: [GALLERY_ROLE] })
      .mockResolvedValueOnce({ data: [] });
    const removeSpy = vi
      .spyOn(rolesApi, 'remove')
      .mockRejectedValueOnce(
        new ApiError('Role is currently assigned to members', 409, {
          assignedMemberCount: 2,
        }),
      )
      .mockResolvedValueOnce({ data: { id: GALLERY_ROLE.id } });

    renderRolesPage(makeAuthUser({ isSuperAdmin: true }));
    await screen.findByText('Gallery Editor');

    await user.click(screen.getByRole('button', { name: 'Delete Gallery Editor' }));

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete role' }));

    await waitFor(() => {
      expect(removeSpy).toHaveBeenNthCalledWith(1, GALLERY_ROLE.id, false);
    });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText(
        'This role is assigned to 2 member(s). Force delete will unassign all of them.',
      ),
    ).toBeInTheDocument();

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Force delete role' }));

    await waitFor(() => {
      expect(removeSpy).toHaveBeenNthCalledWith(2, GALLERY_ROLE.id, true);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('enforces escalation and audit visibility guards for non-Super Admin users', async () => {
    const user = userEvent.setup();

    vi.spyOn(rolesApi, 'list').mockResolvedValue({
      data: [GALLERY_ROLE, COURSE_ADMIN_ROLE],
    });

    renderRolesPage(
      makeAuthUser({
        nama: 'Delegated Role Admin',
        isSuperAdmin: false,
        roles: [{ id: 'role-delegated', slug: 'role-admin', name: 'Role Admin' }],
        permissions: [
          'roles:read',
          'roles:create',
          'roles:update',
          'roles:delete',
          'gallery:create',
        ],
      }),
    );

    await screen.findByText('Gallery Editor');

    expect(screen.getByRole('tab', { name: 'Roles' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Audit Log' })).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Edit Gallery Editor' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete Gallery Editor' })).toBeEnabled();

    expect(screen.getByRole('button', { name: 'Edit Course Curator' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Course Curator' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Create role' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/Create Gallery Items/i)).toBeEnabled();
    expect(within(dialog).getByLabelText(/Delete Courses/i)).toBeDisabled();
  });

  it('opens RoleMembersDialog from member count button and navigates to Member Access tab', async () => {
    const user = userEvent.setup();

    vi.spyOn(rolesApi, 'list').mockResolvedValue({
      data: [GALLERY_ROLE, COURSE_ADMIN_ROLE],
    });
    const getSpy = vi.spyOn(rolesApi, 'get').mockResolvedValue({
      data: {
        ...GALLERY_ROLE,
        members: [
          {
            npm: '2606111111',
            name: 'Alice Wonder',
            nama_panggilan: 'Alice',
            major: 'Ilmu Komputer',
            isSuperAdmin: false,
            assignedAt: 1700000500,
            assignedBy: null,
          },
        ],
      },
    });
    const listTrackedSpy = vi.spyOn(rolesApi, 'listTrackedMembers').mockResolvedValue({
      data: [
        {
          npm: '2606111111',
          name: 'Alice Wonder',
          nama_panggilan: 'Alice',
          major: 'Ilmu Komputer',
          isSuperAdmin: false,
          roles: [{ id: GALLERY_ROLE.id, slug: GALLERY_ROLE.slug, name: GALLERY_ROLE.name }],
          directPermissions: [],
          effectivePermissionCount: 1,
        },
      ],
      total: 1,
      page: 1,
      limit: 15,
      totalPages: 1,
    });

    renderRolesPage(makeAuthUser({ isSuperAdmin: true }));
    await screen.findByText('Gallery Editor');

    await user.click(screen.getByRole('button', { name: 'View members with Gallery Editor' }));

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith(GALLERY_ROLE.id);
    });
    expect(await screen.findByText('Alice Wonder')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open in Member Access' }));

    await waitFor(() => {
      expect(listTrackedSpy).toHaveBeenCalledWith({
        page: 1,
        limit: 15,
        search: undefined,
        roleId: GALLERY_ROLE.id,
        accessType: 'all',
      });
    });
    expect(screen.getByRole('tab', { name: 'Member Access' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
