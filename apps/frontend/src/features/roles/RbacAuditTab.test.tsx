import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RbacAuditLog } from '@zenith/shared';
import { rolesApi } from './api';
import { RbacAuditTab } from './RbacAuditTab';

vi.mock('./api', () => ({
  rolesApi: {
    listAuditLogs: vi.fn(),
  },
}));

const sampleLogs: RbacAuditLog[] = [
  {
    id: 1,
    actorNpm: '2606123456',
    actor: { npm: '2606123456', name: 'Alice Admin', nama_panggilan: 'Alice' },
    action: 'role.created',
    targetType: 'role',
    targetId: 'role-editor',
    beforeState: null,
    afterState: {
      id: 'role-editor',
      slug: 'editor',
      name: 'Editor',
      description: 'Handles media',
      permissions: ['gallery:create', 'gallery:update'],
    },
    createdAt: 1700000000,
  },
  {
    id: 2,
    actorNpm: '2606123456',
    actor: { npm: '2606123456', name: 'Alice Admin', nama_panggilan: 'Alice' },
    action: 'member_access.updated',
    targetType: 'member_access',
    targetId: '2606999999',
    beforeState: {
      roleIds: [],
      directPermissions: [],
      effectivePermissions: [],
    },
    afterState: {
      roleIds: ['role-editor'],
      directPermissions: ['programs:create'],
      effectivePermissions: ['gallery:create', 'gallery:update', 'programs:create'],
    },
    createdAt: 1700000100,
  },
  {
    id: 3,
    actorNpm: '2606123456',
    action: 'role.deleted',
    targetType: 'role',
    targetId: 'role-old',
    beforeState: {
      id: 'role-old',
      slug: 'old',
      name: 'Old Role',
      description: '',
      permissions: ['courses:delete'],
      assignedMemberCount: 1,
    },
    afterState: null,
    createdAt: 1700000200,
  },
];

describe('RbacAuditTab', () => {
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
    vi.clearAllMocks();
  });

  it('fetches and renders audit logs with badges, summaries, and pagination', async () => {
    const user = userEvent.setup();
    vi.mocked(rolesApi.listAuditLogs).mockResolvedValue({
      data: sampleLogs,
      total: 30,
      page: 1,
      limit: 15,
      totalPages: 2,
    });

    render(<RbacAuditTab />);

    expect(await screen.findByText('Role created')).toBeInTheDocument();
    expect(screen.getByText('Access updated')).toBeInTheDocument();
    expect(screen.getByText('Role deleted')).toBeInTheDocument();
    expect(screen.getByText('role-editor')).toBeInTheDocument();
    expect(screen.getByText('2606999999')).toBeInTheDocument();
    expect(screen.getByText(/Created role "Editor"/)).toBeInTheDocument();
    expect(screen.getByText(/\+1 role \(role-editor\); \+1 direct \(programs:create\)/)).toBeInTheDocument();
    expect(screen.getByText(/Deleted role "Old Role".*unassigned 1 members/)).toBeInTheDocument();

    expect(rolesApi.listAuditLogs).toHaveBeenCalledWith({
      page: 1,
      limit: 15,
      targetType: undefined,
    });

    await user.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => {
      expect(rolesApi.listAuditLogs).toHaveBeenLastCalledWith({
        page: 2,
        limit: 15,
        targetType: undefined,
      });
    });
  });

  it('resets page to 1 when targetType filter changes and renders empty state when empty', async () => {
    const user = userEvent.setup();
    vi.mocked(rolesApi.listAuditLogs)
      .mockResolvedValueOnce({
        data: sampleLogs,
        total: 30,
        page: 1,
        limit: 15,
        totalPages: 2,
      })
      .mockResolvedValueOnce({
        data: sampleLogs,
        total: 30,
        page: 2,
        limit: 15,
        totalPages: 2,
      })
      .mockResolvedValueOnce({
        data: [],
        total: 0,
        page: 1,
        limit: 15,
        totalPages: 1,
      });

    render(<RbacAuditTab />);
    await screen.findByText('Role created');

    await user.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(() => {
      expect(rolesApi.listAuditLogs).toHaveBeenCalledWith({
        page: 2,
        limit: 15,
        targetType: undefined,
      });
    });

    await user.click(screen.getByRole('combobox', { name: 'Filter target type' }));
    await user.click(await screen.findByRole('option', { name: 'Roles' }));

    await waitFor(() => {
      expect(rolesApi.listAuditLogs).toHaveBeenLastCalledWith({
        page: 1,
        limit: 15,
        targetType: 'role',
      });
    });
    expect(await screen.findByText('No matching audit logs')).toBeInTheDocument();
  });
});
