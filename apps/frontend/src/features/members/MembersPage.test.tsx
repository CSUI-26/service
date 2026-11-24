import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Permission } from '@zenith/shared';
import type { AuthState } from '@/features/auth/AuthProvider';
import type { AuthUser } from '@/features/auth/types';
import { AuthContext } from '@/features/auth/useAuth';
import MembersPage from './MembersPage';
import { membersApi } from '@/features/members/api';
import { programsApi } from '@/features/programs/api';
import { rolesApi } from '@/features/roles/api';
import type { Member } from '@/features/members/types';
import type { Program } from '@/features/programs/types';
import * as apiModule from '@/lib/api';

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

function renderMembersPage(user: AuthUser) {
  return render(
    <AuthContext.Provider value={makeAuthState(user)}>
      <MembersPage />
    </AuthContext.Provider>,
  );
}

const MEMBERS_FIXTURE: Member[] = [
  {
    npm: '2606123456',
    email: 'baruna@ui.ac.id',
    name: 'Baruna Fandhika',
    nama_panggilan: 'Bar',
    major: 'Sistem Informasi',
    programId: 'si',
    instagram: 'baruna.ui',
    line: 'baruna26',
    github: 'barunaf',
    linkedin: 'baruna-fandhika',
    deskripsi: 'Product engineering student.',
    niche: 'Frontend Developer, UI/UX',
    quotes: 'Keep building.',
    foto: { url: '/api/v1/media/members/2606123456.webp' },
  },
];

const PROGRAMS_FIXTURE: Program[] = [
  {
    id: 'si',
    name: 'Sistem Informasi',
    slug: 'sistem-informasi',
    description: 'Sistem Informasi UI.',
    careers: [],
    courseMapUrl: '',
    driveUrl: '',
    semesters: [],
  },
];

describe('MembersPage', () => {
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

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(programsApi, 'list').mockResolvedValue({ data: PROGRAMS_FIXTURE });
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: MEMBERS_FIXTURE,
      total: 1,
      page: 1,
      totalPages: 1,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders member rows in a dense primitive table and opens edit dialog', async () => {
    const user = userEvent.setup();
    renderMembersPage(
      makeAuthUser({
        nama: 'Super Admin',
        isSuperAdmin: true,
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('2606123456')).toBeInTheDocument();
    expect(screen.getByText('Baruna Fandhika')).toBeInTheDocument();
    expect(screen.getByText('Bar')).toBeInTheDocument();
    expect(screen.getByText('Frontend Developer, UI/UX')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Baruna Fandhika' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('passes anti-slop copy and button accessibility checks', async () => {
    renderMembersPage(
      makeAuthUser({
        nama: 'Super Admin',
        isSuperAdmin: true,
      }),
    );
    await screen.findByRole('table');

    expect(document.body.textContent).not.toContain('—');

    const buttons = screen.getAllByRole('button');
    for (const button of buttons) {
      const accessibleText =
        button.getAttribute('aria-label')?.trim() || button.textContent?.trim() || '';
      expect(accessibleText.length).toBeGreaterThan(0);
    }
  });

  it('hides Add member, Edit, Delete, Manage access, and Actions column for read-only user', async () => {
    renderMembersPage(
      makeAuthUser({
        nama: 'Member PII Reader',
        permissions: ['members:read_pii'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Baruna Fandhika')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /add member/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage access for Baruna Fandhika' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Baruna Fandhika' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Baruna Fandhika' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
  });

  it('shows only Manage access for members:assign_access and opens MemberAccessDialog', async () => {
    const user = userEvent.setup();
    const getAccessSpy = vi.spyOn(rolesApi, 'getMemberAccess').mockResolvedValue({
      data: {
        npm: '2606123456',
        isSuperAdmin: false,
        roleIds: [],
        directPermissions: ['members:read_pii'],
        effectivePermissions: ['members:read_pii'],
      },
    });
    vi.spyOn(rolesApi, 'list').mockResolvedValue({ data: [] });

    renderMembersPage(
      makeAuthUser({
        nama: 'Access Manager',
        permissions: ['members:assign_access'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();

    const manageAccessBtn = screen.getByRole('button', { name: 'Manage access for Baruna Fandhika' });
    expect(manageAccessBtn).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add member/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Baruna Fandhika' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Baruna Fandhika' })).not.toBeInTheDocument();

    await user.click(manageAccessBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Manage member access')).toBeInTheDocument();
    expect(within(dialog).getByText('Baruna Fandhika')).toBeInTheDocument();
    expect(within(dialog).getByText('2606123456')).toBeInTheDocument();
    await waitFor(() => {
      expect(getAccessSpy).toHaveBeenCalledWith('2606123456');
    });
  });

  it('shows Add member, Edit, and Delete controls for members:create + update + delete user', async () => {
    const user = userEvent.setup();
    const removeSpy = vi.spyOn(membersApi, 'remove').mockResolvedValue(undefined);

    renderMembersPage(
      makeAuthUser({
        nama: 'Member CRUD Admin',
        permissions: ['members:create', 'members:update', 'members:delete'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /add member/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Baruna Fandhika' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Baruna Fandhika' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage access for Baruna Fandhika' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Baruna Fandhika' }));

    const confirmDialog = await screen.findByRole('dialog');
    expect(within(confirmDialog).getByText('Delete member', { selector: 'h2' })).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole('button', { name: 'Delete member' }));

    await waitFor(() => {
      expect(removeSpy).toHaveBeenCalledWith('2606123456');
    });
  });

  it('hides Date of birth and omits dateOfBirth from membersApi.update when editing a peer without members:read_pii', async () => {
    const user = userEvent.setup();
    const peerWithoutDob: Member = {
      ...MEMBERS_FIXTURE[0],
      foto: { url: 'https://example.com/avatar.webp' },
    };
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: [peerWithoutDob],
      total: 1,
      page: 1,
      totalPages: 1,
    });
    const updateSpy = vi
      .spyOn(membersApi, 'update')
      .mockResolvedValue({ data: { ...peerWithoutDob, name: 'Baruna Updated' } });

    renderMembersPage(
      makeAuthUser({
        nama: 'Member Editor',
        npm: '2606999001',
        permissions: ['members:update'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Baruna Fandhika' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/date of birth/i)).not.toBeInTheDocument();

    const nameInput = within(dialog).getByLabelText('Full name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Baruna Updated');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });

    const [updatedNpm, payload] = updateSpy.mock.calls[0];
    expect(updatedNpm).toBe('2606123456');
    expect(payload.name).toBe('Baruna Updated');
    expect(payload).not.toHaveProperty('dateOfBirth');
  });
});
