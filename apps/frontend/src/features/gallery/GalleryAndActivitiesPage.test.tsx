import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Activity, GalleryItem, Permission } from '@zenith/shared';
import type { AuthState } from '@/features/auth/AuthProvider';
import type { AuthUser } from '@/features/auth/types';
import { AuthContext } from '@/features/auth/useAuth';
import GalleryPage from './GalleryPage';
import ActivitiesPage from '@/features/activities/ActivitiesPage';
import { activitiesApi } from '@/features/activities/api';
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

function renderGalleryPage(user: AuthUser) {
  return render(
    <AuthContext.Provider value={makeAuthState(user)}>
      <GalleryPage />
    </AuthContext.Provider>,
  );
}

function renderActivitiesPage(user: AuthUser) {
  return render(
    <AuthContext.Provider value={makeAuthState(user)}>
      <ActivitiesPage />
    </AuthContext.Provider>,
  );
}

const GALLERY_FIXTURE: GalleryItem[] = [
  {
    id: 'foto-angkatan-1',
    title: 'Foto Angkatan 1',
    alt: 'Mahasiswa CSUI 2026 berfoto di depan Rektorat UI.',
    category: 'photo',
    isFeatured: true,
    image: {
      url: '/images/gallery/foto-angkatan-1.jpg',
      config: { x: 50, y: 50, zoom: 1, aspect: '16:9' },
    },
    position: 0,
  },
  {
    id: 'racoon-1',
    title: 'Karakter Zenith 1',
    alt: 'Ilustrasi rakun Zenith.',
    category: 'hero',
    isFeatured: false,
    image: {
      url: '/images/gallery/heroes/Racoon1.png',
      config: { x: 50, y: 50, zoom: 1, aspect: '4:7' },
    },
    position: 1,
  },
];

const ACTIVITIES_FIXTURE: Activity[] = [
  {
    id: 'ddp0',
    title: 'DDP0',
    date: '',
    description: 'Latihan pemrograman dasar sebelum masuk kelas.',
    image: {
      url: '/images/about/highlight1.png',
      config: { x: 50, y: 50, zoom: 1, aspect: '16:9' },
    },
    position: 0,
  },
  {
    id: 'psaf',
    title: 'PSAF',
    date: '11-13 Agustus 2026',
    description: 'Pengenalan sistem akademik Fasilkom UI.',
    image: {
      url: '/images/about/highlight1.png',
      config: { x: 50, y: 50, zoom: 1, aspect: '16:9' },
    },
    position: 1,
  },
];

function assertAntiSlopAndAccessibleButtons() {
  expect(document.body.textContent).not.toContain('—');
  expect(document.body.textContent).not.toContain('–');

  const buttons = screen.getAllByRole('button');
  for (const button of buttons) {
    const accessibleText =
      button.getAttribute('aria-label')?.trim() || button.textContent?.trim() || '';
    expect(accessibleText.length).toBeGreaterThan(0);
  }
}

describe('GalleryPage & ActivitiesPage', () => {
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
  });

  afterEach(() => {
    cleanup();
  });

  it('renders GalleryPage table rows, opens create dialog, and passes anti-slop checks', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: GALLERY_FIXTURE,
      total: 2,
      page: 1,
      totalPages: 1,
    });

    renderGalleryPage(
      makeAuthUser({
        nama: 'Super Admin',
        isSuperAdmin: true,
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('foto-angkatan-1')).toBeInTheDocument();
    expect(screen.getByText('Foto Angkatan 1')).toBeInTheDocument();
    expect(screen.getByText('racoon-1')).toBeInTheDocument();
    expect(screen.getByText('Featured')).toBeInTheDocument();

    assertAntiSlopAndAccessibleButtons();

    await user.click(screen.getByRole('button', { name: 'Add item' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Add gallery item')).toBeInTheDocument();
  });

  it('hides GalleryPage Add item, Edit, Delete, and Actions column for read-only user', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: GALLERY_FIXTURE,
      total: 2,
      page: 1,
      totalPages: 1,
    });

    renderGalleryPage(
      makeAuthUser({
        nama: 'Gallery Reader',
        permissions: [],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Foto Angkatan 1')).toBeInTheDocument();
    expect(screen.getByText('Karakter Zenith 1')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Foto Angkatan 1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Foto Angkatan 1' })).not.toBeInTheDocument();

    await user.keyboard('n');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows GalleryPage Add item and Edit without Delete for gallery:create + gallery:update', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: GALLERY_FIXTURE,
      total: 2,
      page: 1,
      totalPages: 1,
    });

    renderGalleryPage(
      makeAuthUser({
        nama: 'Gallery Contributor',
        permissions: ['gallery:create', 'gallery:update'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add item' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Foto Angkatan 1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Foto Angkatan 1' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Foto Angkatan 1' }));
    expect(await screen.findByRole('heading', { name: 'Edit gallery item' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('shows only permitted GalleryPage controls for gallery:create only and gallery:update only', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: GALLERY_FIXTURE,
      total: 2,
      page: 1,
      totalPages: 1,
    });

    renderGalleryPage(
      makeAuthUser({
        nama: 'Gallery Creator',
        permissions: ['gallery:create'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add item' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Foto Angkatan 1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Foto Angkatan 1' })).not.toBeInTheDocument();

    cleanup();

    renderGalleryPage(
      makeAuthUser({
        nama: 'Gallery Editor',
        permissions: ['gallery:update'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Foto Angkatan 1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Foto Angkatan 1' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Foto Angkatan 1' }));
    expect(await screen.findByRole('heading', { name: 'Edit gallery item' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('renders ActivitiesPage rows, opens create dialog, deletes via ConfirmDialog, and passes anti-slop checks', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: ACTIVITIES_FIXTURE,
      total: 2,
      page: 1,
      totalPages: 1,
    });
    const removeSpy = vi.spyOn(activitiesApi, 'remove').mockResolvedValue(undefined);

    renderActivitiesPage(
      makeAuthUser({
        nama: 'Super Admin',
        isSuperAdmin: true,
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('ddp0')).toBeInTheDocument();
    expect(screen.getByText('PSAF')).toBeInTheDocument();
    expect(screen.getByText('11-13 Agustus 2026')).toBeInTheDocument();

    assertAntiSlopAndAccessibleButtons();

    await user.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Add activity', { selector: 'h2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Delete PSAF' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete activity' }));
    expect(removeSpy).toHaveBeenCalledWith('psaf');
  });

  it('hides ActivitiesPage Add activity, Edit, Delete, and Actions column for read-only user', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: ACTIVITIES_FIXTURE,
      total: 2,
      page: 1,
      totalPages: 1,
    });

    renderActivitiesPage(
      makeAuthUser({
        nama: 'Activities Reader',
        permissions: [],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('DDP0')).toBeInTheDocument();
    expect(screen.getByText('PSAF')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit PSAF' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete PSAF' })).not.toBeInTheDocument();

    await user.keyboard('n');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows only permitted ActivitiesPage controls for activities:update only and activities:delete only', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockResolvedValue({
      data: ACTIVITIES_FIXTURE,
      total: 2,
      page: 1,
      totalPages: 1,
    });

    renderActivitiesPage(
      makeAuthUser({
        nama: 'Activities Editor',
        permissions: ['activities:update'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit PSAF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete PSAF' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit PSAF' }));
    expect(await screen.findByRole('heading', { name: 'Edit activity' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();

    cleanup();

    renderActivitiesPage(
      makeAuthUser({
        nama: 'Activities Deleter',
        permissions: ['activities:delete'],
      }),
    );

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit PSAF' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete PSAF' })).toBeInTheDocument();
  });
});
