import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RoleDetail, RoleSummary } from '@zenith/shared';
import { rolesApi } from '@/features/roles/api';
import { RoleMembersDialog } from '@/features/roles/RoleMembersDialog';

const ROLE_SUMMARY: RoleSummary = {
  id: 'role-gallery',
  slug: 'gallery-editor',
  name: 'Gallery Editor',
  description: 'Manages gallery uploads',
  permissions: ['gallery:create', 'gallery:update'],
  memberCount: 2,
  createdAt: 1700000000,
  updatedAt: 1700000000,
};

const ROLE_DETAIL: RoleDetail = {
  ...ROLE_SUMMARY,
  members: [
    {
      npm: '2606111111',
      name: 'Alice Wonder',
      nama_panggilan: 'Alice',
      major: 'Ilmu Komputer',
      isSuperAdmin: false,
      assignedAt: 1700000500,
      assignedBy: { npm: '2606888572', name: 'Super Admin' },
    },
    {
      npm: '2606222222',
      name: 'Bob Builder',
      nama_panggilan: 'Bob',
      major: 'Sistem Informasi',
      isSuperAdmin: true,
      assignedAt: 1700000600,
      assignedBy: null,
    },
  ],
};

describe('RoleMembersDialog', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('fetches role detail, displays member metadata, filters client-side, and triggers callbacks', async () => {
    const user = userEvent.setup();
    const getSpy = vi.spyOn(rolesApi, 'get').mockResolvedValue({ data: ROLE_DETAIL });
    const onManageAccess = vi.fn();
    const onViewInDirectory = vi.fn();

    render(
      <RoleMembersDialog
        open
        onOpenChange={() => {}}
        role={ROLE_SUMMARY}
        canAssignAccess
        onManageAccess={onManageAccess}
        onViewInDirectory={onViewInDirectory}
      />,
    );

    expect(await screen.findByText('Alice Wonder')).toBeInTheDocument();
    expect(getSpy).toHaveBeenCalledWith('role-gallery');
    expect(screen.getByText('Ilmu Komputer')).toBeInTheDocument();
    expect(screen.getByText('by Super Admin')).toBeInTheDocument();
    expect(screen.getByText('Bob Builder')).toBeInTheDocument();
    expect(screen.getByText('Super Admin')).toBeInTheDocument();

    // Filter client-side
    await user.type(screen.getByLabelText('Filter role members'), '2606222222');
    expect(screen.queryByText('Alice Wonder')).not.toBeInTheDocument();
    expect(screen.getByText('Bob Builder')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('Alice Wonder')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Manage access for Alice Wonder' }));
    expect(onManageAccess).toHaveBeenCalledWith({ npm: '2606111111', name: 'Alice Wonder' });

    await user.click(screen.getByRole('button', { name: 'Open in Member Access' }));
    expect(onViewInDirectory).toHaveBeenCalledWith('role-gallery');
  });

  it('hides manage action when canAssignAccess is false and shows empty state when unassigned', async () => {
    vi.spyOn(rolesApi, 'get').mockResolvedValue({
      data: { ...ROLE_SUMMARY, memberCount: 0, members: [] },
    });

    render(
      <RoleMembersDialog
        open
        onOpenChange={() => {}}
        role={{ ...ROLE_SUMMARY, memberCount: 0 }}
        canAssignAccess={false}
        onManageAccess={vi.fn()}
      />,
    );

    expect(await screen.findByText('No members assigned')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Manage access/i })).not.toBeInTheDocument();
  });

  it('shows error state and retries fetching role detail', async () => {
    const user = userEvent.setup();
    const getSpy = vi
      .spyOn(rolesApi, 'get')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ data: ROLE_DETAIL });

    render(
      <RoleMembersDialog
        open
        onOpenChange={() => {}}
        role={ROLE_SUMMARY}
        canAssignAccess
        onManageAccess={vi.fn()}
      />,
    );

    expect(await screen.findByText('Network error')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Try again/i }));

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('Alice Wonder')).toBeInTheDocument();
  });
});
