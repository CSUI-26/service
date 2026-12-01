import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RbacTrackedMember, RoleSummary } from '@zenith/shared';
import { rolesApi } from '@/features/roles/api';
import { MemberAccessTab } from '@/features/roles/MemberAccessTab';

const ROLES: RoleSummary[] = [
  {
    id: 'role-gallery',
    slug: 'gallery-editor',
    name: 'Gallery Editor',
    description: 'Manages gallery',
    permissions: ['gallery:create'],
    memberCount: 1,
    createdAt: 1700000000,
    updatedAt: 1700000000,
  },
];

const TRACKED_MEMBERS: RbacTrackedMember[] = [
  {
    npm: '2606888572',
    name: 'Super Admin',
    nama_panggilan: 'Super',
    major: 'Ilmu Komputer',
    isSuperAdmin: true,
    roles: [],
    directPermissions: [],
    effectivePermissionCount: 29,
  },
  {
    npm: '2606111111',
    name: 'Alice Wonder',
    nama_panggilan: 'Alice',
    major: 'Sistem Informasi',
    isSuperAdmin: false,
    roles: [{ id: 'role-gallery', slug: 'gallery-editor', name: 'Gallery Editor' }],
    directPermissions: ['programs:create'],
    effectivePermissionCount: 2,
  },
];

describe('MemberAccessTab', () => {
  beforeAll(() => {
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
    }
    if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => {};
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => {};
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders tracked members with roles, direct count, effective count, and triggers manage access', async () => {
    const user = userEvent.setup();
    const listSpy = vi.spyOn(rolesApi, 'listTrackedMembers').mockResolvedValue({
      data: TRACKED_MEMBERS,
      total: 2,
      page: 1,
      limit: 15,
      totalPages: 1,
    });
    const onManageAccess = vi.fn();

    render(
      <MemberAccessTab
        roles={ROLES}
        roleFilter=""
        onRoleFilterChange={vi.fn()}
        canAssignAccess
        onManageAccess={onManageAccess}
      />,
    );

    expect(await screen.findByText('Alice Wonder')).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledWith({
      page: 1,
      limit: 15,
      search: undefined,
      roleId: undefined,
      accessType: 'all',
    });

    expect(screen.getAllByText('Super Admin').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Gallery Editor')).toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByText('29 / 29')).toBeInTheDocument();
    expect(screen.getByText('2 / 29')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Manage access for Alice Wonder' }));
    expect(onManageAccess).toHaveBeenCalledWith({ npm: '2606111111', name: 'Alice Wonder' });
  });

  it('updates filters and resets cleanly', async () => {
    const user = userEvent.setup();
    const listSpy = vi.spyOn(rolesApi, 'listTrackedMembers').mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      limit: 15,
      totalPages: 1,
    });
    const onRoleFilterChange = vi.fn();

    render(
      <MemberAccessTab
        roles={ROLES}
        roleFilter="role-gallery"
        onRoleFilterChange={onRoleFilterChange}
        canAssignAccess={false}
        onManageAccess={vi.fn()}
      />,
    );

    expect(await screen.findByText('No matching members')).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalledWith({
      page: 1,
      limit: 15,
      search: undefined,
      roleId: 'role-gallery',
      accessType: 'all',
    });

    await user.click(screen.getByRole('combobox', { name: 'Filter by access type' }));
    await user.click(await screen.findByRole('option', { name: 'Super Admins' }));

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith({
        page: 1,
        limit: 15,
        search: undefined,
        roleId: 'role-gallery',
        accessType: 'superadmin',
      });
    });

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onRoleFilterChange).toHaveBeenCalledWith('');
  });
});
