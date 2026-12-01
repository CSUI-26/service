import { afterEach, describe, expect, it, vi } from 'vitest';
import { rolesApi } from './api';

describe('rolesApi', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls GET /roles for list()', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), { status: 200 }),
    );

    await rolesApi.list();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/roles',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('URL-encodes role id in get(), update(), and remove()', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ data: { id: 'a/b' } }), { status: 200 }),
    );

    await rolesApi.get('a/b');
    await rolesApi.update('a/b', { name: 'Updated' });
    await rolesApi.remove('a/b');
    await rolesApi.remove('a/b', true);

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/roles/a%2Fb');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/roles/a%2Fb');
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe('PUT');
    expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/roles/a%2Fb');
    expect((fetchMock.mock.calls[2][1] as RequestInit).method).toBe('DELETE');
    expect(fetchMock.mock.calls[3][0]).toBe('/api/v1/roles/a%2Fb?force=true');
  });

  it('calls POST /roles for create()', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: { id: 'role-1' } }), { status: 201 }),
    );

    await rolesApi.create({
      slug: 'editor',
      name: 'Editor',
      description: 'Content editor',
      permissions: ['gallery:create'],
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/roles');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(
      JSON.stringify({
        slug: 'editor',
        name: 'Editor',
        description: 'Content editor',
        permissions: ['gallery:create'],
      }),
    );
  });

  it('calls member access endpoints with encoded npm', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ data: { npm: '2606887550' } }), { status: 200 }),
    );

    await rolesApi.getMemberAccess('2606887550');
    await rolesApi.updateMemberAccess('2606887550', {
      roleIds: ['role-1'],
      directPermissions: ['programs:create'],
    });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/members/2606887550/access');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/members/2606887550/access');
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe('PUT');
  });

  it('serializes audit log filters cleanly', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({ data: [], total: 0, page: 1, limit: 20, totalPages: 1 }),
        { status: 200 },
      ),
    );

    await rolesApi.listAuditLogs();
    await rolesApi.listAuditLogs({
      page: 2,
      limit: 50,
      targetType: 'member_access',
      actorNpm: ' 2606887550 ',
    });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/rbac/audit-logs');
    expect(fetchMock.mock.calls[1][0]).toBe(
      '/api/v1/rbac/audit-logs?page=2&limit=50&targetType=member_access&actorNpm=2606887550',
    );
  });

  it('serializes tracked member filters cleanly', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({ data: [], total: 0, page: 1, limit: 15, totalPages: 1 }),
        { status: 200 },
      ),
    );

    await rolesApi.listTrackedMembers();
    await rolesApi.listTrackedMembers({
      page: 2,
      limit: 15,
      search: ' alice ',
      roleId: 'role-editor',
      accessType: 'role',
    });
    await rolesApi.listTrackedMembers({ accessType: 'all' });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/rbac/members');
    expect(fetchMock.mock.calls[1][0]).toBe(
      '/api/v1/rbac/members?page=2&limit=15&search=alice&roleId=role-editor&accessType=role',
    );
    expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/rbac/members');
  });
});
