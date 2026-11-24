import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PERMISSIONS, type Permission, type RoleSummary } from '@zenith/shared';
import type { AuthState } from '@/features/auth/AuthProvider';
import type { AuthUser } from '@/features/auth/types';
import { useAuth } from '@/features/auth/useAuth';
import { RoleFormDialog } from './RoleFormDialog';

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: vi.fn(),
}));

function makeAuthState(overrides: Partial<AuthUser> = {}): AuthState {
  const user: AuthUser = {
    nama: 'Admin User',
    npm: '2606123456',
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

describe('RoleFormDialog', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('auto-generates kebab-case slug from name until slug is manually edited', async () => {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue(makeAuthState({ isSuperAdmin: true }));
    const onSubmit = vi.fn();

    render(
      <RoleFormDialog
        open
        onOpenChange={vi.fn()}
        editing={null}
        saving={false}
        onSubmit={onSubmit}
      />,
    );

    const nameInput = screen.getByLabelText('Role name');
    const slugInput = screen.getByLabelText('Slug') as HTMLInputElement;

    await user.type(nameInput, 'Content Editor');
    expect(slugInput.value).toBe('content-editor');

    await user.clear(slugInput);
    await user.type(slugInput, 'custom-slug');
    await user.type(nameInput, ' Pro');
    expect(slugInput.value).toBe('custom-slug');

    await user.click(screen.getByLabelText(/Create Gallery Items/i));
    await user.click(screen.getByRole('button', { name: 'Create role' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        {
          name: 'Content Editor Pro',
          slug: 'custom-slug',
          description: '',
          permissions: ['gallery:create'],
        },
        expect.anything(),
      );
    });
  });

  it('shows inline validation errors for empty name or invalid slug', async () => {
    const user = userEvent.setup();
    vi.mocked(useAuth).mockReturnValue(makeAuthState({ isSuperAdmin: true }));
    const onSubmit = vi.fn();

    render(
      <RoleFormDialog
        open
        onOpenChange={vi.fn()}
        editing={null}
        saving={false}
        onSubmit={onSubmit}
      />,
    );

    await user.type(screen.getByLabelText('Slug'), 'INVALID SLUG!');
    await user.click(screen.getByRole('button', { name: 'Create role' }));

    expect(await screen.findByText('Role name is required')).toBeInTheDocument();
    expect(
      await screen.findByText('Slug must contain lowercase letters, numbers, and single hyphens'),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('limits grantable permissions for non-superadmin users and populates editing values', () => {
    vi.mocked(useAuth).mockReturnValue(
      makeAuthState({
        isSuperAdmin: false,
        permissions: ['gallery:create', 'roles:update'],
      }),
    );

    const editing: RoleSummary = {
      id: 'role-1',
      slug: 'gallery-editor',
      name: 'Gallery Editor',
      description: 'Manages gallery uploads',
      permissions: ['gallery:create'],
      memberCount: 2,
      createdAt: 1700000000,
      updatedAt: 1700000000,
    };

    render(
      <RoleFormDialog
        open
        onOpenChange={vi.fn()}
        editing={editing}
        saving={false}
        onSubmit={vi.fn()}
      />,
    );

    expect((screen.getByLabelText('Role name') as HTMLInputElement).value).toBe('Gallery Editor');
    expect((screen.getByLabelText('Slug') as HTMLInputElement).value).toBe('gallery-editor');
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe(
      'Manages gallery uploads',
    );
    expect(screen.getByLabelText(/Create Gallery Items/i)).not.toBeDisabled();
    expect(screen.getByLabelText(/Delete Programs/i)).toBeDisabled();
    expect(PERMISSIONS.length).toBeGreaterThan(0);
  });
});
