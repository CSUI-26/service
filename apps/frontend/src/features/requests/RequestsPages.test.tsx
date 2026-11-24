import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  ContentRequestDetail,
  ContentRequestSummary,
  FeedbackThreadDetail,
  FeedbackThreadSummary,
  Permission,
} from '@zenith/shared';
import type { AuthState } from '@/features/auth/AuthProvider';
import { AuthContext } from '@/features/auth/useAuth';
import type { AuthUser } from '@/features/auth/types';
import ContentRequestsPage from '@/features/content-requests/ContentRequestsPage';
import FeedbackPage from '@/features/feedback/FeedbackPage';
import AdminRequestsPage from '@/features/requests/AdminRequestsPage';
import * as apiModule from '@/lib/api';

function makeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    nama: 'Budi Santoso',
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

const MEMBER_USER = makeAuthUser();

const SUPER_ADMIN_USER = makeAuthUser({
  nama: 'Admin Zenith',
  npm: '2606888572',
  isSuperAdmin: true,
  roles: [{ id: 'role-super-admin', slug: 'super-admin', name: 'Super Admin' }],
});

const CONTENT_SUMMARY: ContentRequestSummary = {
  id: 42,
  authorNpm: MEMBER_USER.npm!,
  author: {
    npm: MEMBER_USER.npm!,
    name: MEMBER_USER.nama,
    nama_panggilan: 'Budi',
  },
  contentType: 'achievement',
  title: 'Request Prestasi Gemastik 2026',
  description: 'Tim ZenithSec meraih juara 2 bidang Keamanan Siber.',
  status: 'open',
  image: null,
  messageCount: 1,
  createdAt: 1796000000,
  updatedAt: 1796000500,
};

const CONTENT_DETAIL: ContentRequestDetail = {
  ...CONTENT_SUMMARY,
  messages: [
    {
      id: 101,
      requestId: 42,
      authorNpm: MEMBER_USER.npm!,
      authorRole: 'user',
      author: CONTENT_SUMMARY.author,
      body: 'Mohon bantuannya untuk verifikasi sertifikat.',
      image: null,
      createdAt: 1796000200,
      updatedAt: 1796000200,
    },
  ],
};

const FEEDBACK_SUMMARY: FeedbackThreadSummary = {
  id: 77,
  authorNpm: MEMBER_USER.npm!,
  author: CONTENT_SUMMARY.author,
  category: 'help',
  title: 'Kendala Akses Profil',
  description: 'Mohon bantu cek email SSO saya.',
  status: 'in_progress',
  image: null,
  externalUrl: 'https://example.com/issue',
  messageCount: 1,
  createdAt: 1796001000,
  updatedAt: 1796001500,
};

const FEEDBACK_DETAIL: FeedbackThreadDetail = {
  ...FEEDBACK_SUMMARY,
  messages: [
    {
      id: 201,
      threadId: 77,
      authorNpm: SUPER_ADMIN_USER.npm!,
      authorRole: 'admin',
      author: {
        npm: SUPER_ADMIN_USER.npm!,
        name: SUPER_ADMIN_USER.nama,
        nama_panggilan: 'Admin',
      },
      body: 'Sedang kami periksa.',
      image: null,
      createdAt: 1796001200,
      updatedAt: 1796001200,
    },
  ],
};

function renderWithAuth(ui: React.ReactElement, user: AuthUser) {
  return render(<AuthContext.Provider value={makeAuthState(user)}>{ui}</AuthContext.Provider>);
}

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

describe('ContentRequestsPage, FeedbackPage & AdminRequestsPage', () => {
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

  it('renders simplified ContentRequestFormDialog with dynamic per-type Detail Konten instructions and no metadata fields', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path, init) => {
      if (init?.method === 'POST' && path === '/content-requests') {
        return { data: CONTENT_DETAIL };
      }
      if (path.startsWith('/content-requests/42')) {
        return { data: CONTENT_DETAIL };
      }
      return {
        data: [CONTENT_SUMMARY],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      };
    });

    renderWithAuth(<ContentRequestsPage />, MEMBER_USER);

    expect(await screen.findByText('Request Prestasi Gemastik 2026')).toBeInTheDocument();
    expect(screen.getByText('1. Pilih Jenis Konten')).toBeInTheDocument();
    assertAntiSlopAndAccessibleButtons();

    await user.click(screen.getByRole('button', { name: 'Ajukan Konten' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    // Tahun, Nama Tim, and separate Link Drive inputs must not be rendered
    expect(screen.queryByLabelText(/nama tim/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/tahun/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/link drive/i)).not.toBeInTheDocument();

    // Default Achievement instruction on Detail Konten
    expect(screen.getByText(/Petunjuk Achievement:/i)).toBeInTheDocument();
    expect(screen.getByText(/foto tambahan dan sertifikat/i)).toBeInTheDocument();

    // Switch to Galeri -> instruction updates for Gallery
    await user.click(screen.getByRole('combobox', { name: 'Jenis Konten' }));
    await user.click(await screen.findByRole('option', { name: 'Galeri' }));
    expect(screen.getByText(/Petunjuk Galeri:/i)).toBeInTheDocument();
    expect(screen.getByText(/link folder Google Drive di Detail Konten/i)).toBeInTheDocument();

    // Switch to Kegiatan -> instruction updates for Activity
    await user.click(screen.getByRole('combobox', { name: 'Jenis Konten' }));
    await user.click(await screen.findByRole('option', { name: 'Kegiatan' }));
    expect(screen.getByText(/Petunjuk Kegiatan:/i)).toBeInTheDocument();

    // Switch back to Achievement and submit clean payload
    await user.click(screen.getByRole('combobox', { name: 'Jenis Konten' }));
    await user.click(await screen.findByRole('option', { name: 'Achievement' }));

    fireEvent.change(screen.getByLabelText('Judul Konten'), {
      target: { value: 'Juara 1 Compfest 2026' },
    });
    fireEvent.change(screen.getByLabelText('Detail Konten'), {
      target: {
        value: 'Tim meraih juara 1 CTF 2026. Link Drive: https://drive.google.com/ctf',
      },
    });
    await user.click(screen.getByRole('button', { name: 'Kirim Permintaan' }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        '/content-requests',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    const postCall = apiSpy.mock.calls.find(
      ([p, init]) => p === '/content-requests' && init?.method === 'POST',
    );
    const body = JSON.parse(String(postCall?.[1]?.body));
    expect(body).toEqual({
      contentType: 'achievement',
      title: 'Juara 1 Compfest 2026',
      description: 'Tim meraih juara 1 CTF 2026. Link Drive: https://drive.google.com/ctf',
      image: null,
    });
  });

  it('renders FeedbackPage, filters categories, and creates a thread via /feedback', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path, init) => {
      if (init?.method === 'POST' && path === '/feedback') {
        return { data: FEEDBACK_DETAIL };
      }
      if (path.startsWith('/feedback/77')) {
        return { data: FEEDBACK_DETAIL };
      }
      return {
        data: [FEEDBACK_SUMMARY],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      };
    });

    renderWithAuth(<FeedbackPage />, MEMBER_USER);

    expect(await screen.findByText('Kendala Akses Profil')).toBeInTheDocument();
    assertAntiSlopAndAccessibleButtons();

    await user.click(screen.getByRole('button', { name: 'Bantuan' }));
    await waitFor(() => {
      expect(apiSpy.mock.calls.some(([url]) => String(url).includes('category=help'))).toBe(true);
    });

    await user.click(screen.getByRole('button', { name: 'Kirim Pesan Baru' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Judul'), {
      target: { value: 'Saran Fitur Baru' },
    });
    fireEvent.change(screen.getByLabelText('Detail Pesan'), {
      target: { value: 'Tambahkan filter tahun di galeri.' },
    });
    await user.click(screen.getByRole('button', { name: 'Kirim Pesan' }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        '/feedback',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    expect(await screen.findByText('Sedang kami periksa.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tutup Thread' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kirim Balasan' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tulis balasan')).toBeInTheDocument();
  });

  it('renders two-tab AdminRequestsPage calling /content-requests and /feedback', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path.startsWith('/content-requests/42')) {
        return { data: CONTENT_DETAIL };
      }
      if (path.startsWith('/content-requests')) {
        return {
          data: [CONTENT_SUMMARY],
          total: 1,
          page: 1,
          limit: 15,
          totalPages: 1,
        };
      }
      if (path.startsWith('/feedback/77')) {
        return { data: FEEDBACK_DETAIL };
      }
      return {
        data: [FEEDBACK_SUMMARY],
        total: 1,
        page: 1,
        limit: 15,
        totalPages: 1,
      };
    });

    renderWithAuth(<AdminRequestsPage />, SUPER_ADMIN_USER);

    expect(await screen.findByText('Request Prestasi Gemastik 2026')).toBeInTheDocument();
    expect(screen.getByText('#42')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New content request' })).toBeInTheDocument();
    assertAntiSlopAndAccessibleButtons();

    await user.click(screen.getByRole('tab', { name: 'Feedback & Help' }));
    expect(await screen.findByText('Kendala Akses Profil')).toBeInTheDocument();
    expect(screen.getByText('#77')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New feedback thread' })).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Inspect thread Kendala Akses Profil' }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Sedang kami periksa.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Thread status' })).toBeInTheDocument();
  });

  it('scopes AdminRequestsPage to read-only Content Requests for content_requests:read_all only', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path.startsWith('/content-requests/42')) {
        return { data: CONTENT_DETAIL };
      }
      if (path.startsWith('/content-requests')) {
        return {
          data: [CONTENT_SUMMARY],
          total: 1,
          page: 1,
          limit: 15,
          totalPages: 1,
        };
      }
      throw new Error(`Unexpected request to ${path}`);
    });

    const reviewer = makeAuthUser({
      nama: 'Content Reviewer',
      npm: '2606999001',
      permissions: ['content_requests:read_all'],
    });

    renderWithAuth(<AdminRequestsPage />, reviewer);

    expect(await screen.findByText('Request Prestasi Gemastik 2026')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Content Requests' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Feedback & Help' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New content request' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete Request Prestasi Gemastik 2026' }),
    ).not.toBeInTheDocument();
    expect(apiSpy.mock.calls.some(([url]) => String(url).startsWith('/feedback'))).toBe(false);
    assertAntiSlopAndAccessibleButtons();

    await user.click(
      screen.getByRole('button', { name: 'Inspect thread Request Prestasi Gemastik 2026' }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText('Mohon bantuannya untuk verifikasi sertifikat.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Thread status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close Thread' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send Reply' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Write a reply')).not.toBeInTheDocument();
  });

  it('shows Content Requests moderation controls for content_requests:read_all + content_requests:manage without Feedback tab', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path.startsWith('/content-requests/42')) {
        return { data: CONTENT_DETAIL };
      }
      if (path.startsWith('/content-requests')) {
        return {
          data: [CONTENT_SUMMARY],
          total: 1,
          page: 1,
          limit: 15,
          totalPages: 1,
        };
      }
      throw new Error(`Unexpected request to ${path}`);
    });

    const moderator = makeAuthUser({
      nama: 'Content Moderator',
      npm: '2606999002',
      permissions: ['content_requests:read_all', 'content_requests:manage'],
    });

    renderWithAuth(<AdminRequestsPage />, moderator);

    expect(await screen.findByText('Request Prestasi Gemastik 2026')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Feedback & Help' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New content request' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Delete Request Prestasi Gemastik 2026' }),
    ).toBeInTheDocument();
    expect(apiSpy.mock.calls.some(([url]) => String(url).startsWith('/feedback'))).toBe(false);

    await user.click(
      screen.getByRole('button', { name: 'Inspect thread Request Prestasi Gemastik 2026' }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Thread status' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('defaults to read-only Feedback view without fetching content requests for feedback:read_all only', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path.startsWith('/feedback/77')) {
        return { data: FEEDBACK_DETAIL };
      }
      if (path.startsWith('/feedback')) {
        return {
          data: [FEEDBACK_SUMMARY],
          total: 1,
          page: 1,
          limit: 15,
          totalPages: 1,
        };
      }
      throw new Error(`Unexpected request to ${path}`);
    });

    const feedbackReviewer = makeAuthUser({
      nama: 'Feedback Reviewer',
      npm: '2606999003',
      permissions: ['feedback:read_all'],
    });

    renderWithAuth(<AdminRequestsPage />, feedbackReviewer);

    expect(await screen.findByText('Kendala Akses Profil')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Feedback & Help' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Content Requests' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New feedback thread' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete Kendala Akses Profil' }),
    ).not.toBeInTheDocument();
    expect(
      apiSpy.mock.calls.some(([url]) => String(url).startsWith('/content-requests')),
    ).toBe(false);
    assertAntiSlopAndAccessibleButtons();

    await user.click(
      screen.getByRole('button', { name: 'Inspect thread Kendala Akses Profil' }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Sedang kami periksa.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Thread status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close Thread' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send Reply' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Write a reply')).not.toBeInTheDocument();
  });

  it('shows Feedback moderation controls for feedback:read_all + feedback:manage without Content Requests tab', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path) => {
      if (path.startsWith('/feedback/77')) {
        return { data: FEEDBACK_DETAIL };
      }
      if (path.startsWith('/feedback')) {
        return {
          data: [FEEDBACK_SUMMARY],
          total: 1,
          page: 1,
          limit: 15,
          totalPages: 1,
        };
      }
      throw new Error(`Unexpected request to ${path}`);
    });

    const feedbackModerator = makeAuthUser({
      nama: 'Feedback Moderator',
      npm: '2606999004',
      permissions: ['feedback:read_all', 'feedback:manage'],
    });

    renderWithAuth(<AdminRequestsPage />, feedbackModerator);

    expect(await screen.findByText('Kendala Akses Profil')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Content Requests' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New feedback thread' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Delete Kendala Akses Profil' }),
    ).toBeInTheDocument();
    expect(
      apiSpy.mock.calls.some(([url]) => String(url).startsWith('/content-requests')),
    ).toBe(false);

    await user.click(
      screen.getByRole('button', { name: 'Inspect thread Kendala Akses Profil' }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Thread status' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('allows a content_requests:read_all-only user to edit their own thread from AdminRequestsPage', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path, init) => {
      if (path === '/content-requests/42' && init?.method === 'PUT') {
        return {
          data: {
            ...CONTENT_DETAIL,
            title: 'Updated Own Request Title',
          },
        };
      }
      if (path.startsWith('/content-requests/42')) {
        return { data: CONTENT_DETAIL };
      }
      if (path.startsWith('/content-requests')) {
        return {
          data: [CONTENT_SUMMARY],
          total: 1,
          page: 1,
          limit: 15,
          totalPages: 1,
        };
      }
      throw new Error(`Unexpected request to ${path}`);
    });

    const ownAuthorReviewer = makeAuthUser({
      nama: MEMBER_USER.nama,
      npm: MEMBER_USER.npm,
      permissions: ['content_requests:read_all'],
    });

    renderWithAuth(<AdminRequestsPage />, ownAuthorReviewer);

    expect(await screen.findByText('Request Prestasi Gemastik 2026')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Inspect thread Request Prestasi Gemastik 2026' }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Thread status' })).not.toBeInTheDocument();

    const editButton = screen.getByRole('button', { name: 'Edit' });
    await user.click(editButton);

    expect(await screen.findByRole('heading', { name: 'Edit content request' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Updated Own Request Title' },
    });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        '/content-requests/42',
        expect.objectContaining({ method: 'PUT' }),
      );
    });

    const putCall = apiSpy.mock.calls.find(
      ([p, init]) => p === '/content-requests/42' && init?.method === 'PUT',
    );
    expect(JSON.parse(String(putCall?.[1]?.body))).toMatchObject({
      title: 'Updated Own Request Title',
    });
  });

  it('allows a feedback:read_all-only user to edit their own thread from AdminRequestsPage', async () => {
    const user = userEvent.setup();
    const apiSpy = vi.spyOn(apiModule, 'api').mockImplementation(async (path, init) => {
      if (path === '/feedback/77' && init?.method === 'PUT') {
        return {
          data: {
            ...FEEDBACK_DETAIL,
            title: 'Updated Own Feedback Subject',
          },
        };
      }
      if (path.startsWith('/feedback/77')) {
        return { data: FEEDBACK_DETAIL };
      }
      if (path.startsWith('/feedback')) {
        return {
          data: [FEEDBACK_SUMMARY],
          total: 1,
          page: 1,
          limit: 15,
          totalPages: 1,
        };
      }
      throw new Error(`Unexpected request to ${path}`);
    });

    const ownAuthorReviewer = makeAuthUser({
      nama: MEMBER_USER.nama,
      npm: MEMBER_USER.npm,
      permissions: ['feedback:read_all'],
    });

    renderWithAuth(<AdminRequestsPage />, ownAuthorReviewer);

    expect(await screen.findByText('Kendala Akses Profil')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Inspect thread Kendala Akses Profil' }),
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Thread status' })).not.toBeInTheDocument();

    const editButton = screen.getByRole('button', { name: 'Edit' });
    await user.click(editButton);

    expect(await screen.findByRole('heading', { name: 'Edit feedback thread' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Subject'), {
      target: { value: 'Updated Own Feedback Subject' },
    });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        '/feedback/77',
        expect.objectContaining({ method: 'PUT' }),
      );
    });

    const putCall = apiSpy.mock.calls.find(
      ([p, init]) => p === '/feedback/77' && init?.method === 'PUT',
    );
    expect(JSON.parse(String(putCall?.[1]?.body))).toMatchObject({
      title: 'Updated Own Feedback Subject',
    });
  });
});
