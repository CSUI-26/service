import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { InjectOptions } from 'fastify';
import { inArray, like } from 'drizzle-orm';
import type { Permission, RbacAuditLog } from '@zenith/shared';
import { createApp } from '../app.js';
import { ADMIN_NPM_LIST } from '../config/auth.js';
import { db } from '../db/client.js';
import {
  achievements,
  contentRequests,
  galleryItems,
  memberPermissions,
  memberRoles,
  members,
  programs,
  rbacAuditLogs,
  roles,
} from '../db/schema.js';
import { invalidateMemberAuthCache, signToken } from '../middleware/auth.js';
import { ensureTestMembers } from './helpers/test-members.js';

const ENV_SUPERADMIN_NPM = '2606888572';
const UNWHITELISTED_ENV_NPM = '2606999099';

const NPM_ALICE = '2606999001';
const NPM_BOB = '2606999002';
const NPM_CHARLIE = '2606999003';
const NPM_DANA = '2606999004';
const NPM_CREATED = '2606999005';
const DISPOSABLE_NPMS = [NPM_ALICE, NPM_BOB, NPM_CHARLIE, NPM_DANA] as const;
const CLEANUP_NPMS = [...DISPOSABLE_NPMS, NPM_CREATED] as const;

const DEFAULT_FOTO = {
  url: '',
  config: { x: 50, y: 50, zoom: 1, aspect: '1:1' },
};

const WEBP_1X1 = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x11, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
  0x05, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00, 0x00,
]);

function buildMultipartBody(
  filename: string,
  contentType: string,
  content: Buffer,
  boundary = '----ZenithRbacTestBoundary',
) {
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([header, content, footer]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('Granular RBAC API integration', () => {
  let app: ReturnType<typeof createApp>;
  let prevS3Endpoint: string | undefined;
  let injectSeq = 0;

  const superAdminToken = signToken({ nama: 'Admin Test', npm: ENV_SUPERADMIN_NPM });
  const aliceToken = signToken({ nama: 'Zzz RBAC Member 1', npm: NPM_ALICE });
  const charlieToken = signToken({ nama: 'Zzz RBAC Member 3', npm: NPM_CHARLIE });

  const createdRoleIds = new Set<string>();
  const createdGalleryIds = new Set<string>();
  const createdAchievementIds = new Set<string>();
  const createdContentRequestIds = new Set<number>();

  // Isolate per-request remoteAddress so @fastify/rate-limit (max 100/min per IP) never throttles the suite.
  function nextRemoteIp(): string {
    injectSeq += 1;
    return `127.0.2.${(injectSeq % 200) + 1}`;
  }

  async function api(opts: InjectOptions) {
    return app.inject({
      remoteAddress: nextRemoteIp(),
      ...opts,
    });
  }

  async function setMemberAccess(
    npm: string,
    roleIds: string[],
    directPermissions: Permission[],
    actorToken = superAdminToken,
  ) {
    const res = await api({
      method: 'PUT',
      url: `/api/v1/members/${npm}/access`,
      headers: { cookie: `token=${actorToken}` },
      payload: { roleIds, directPermissions },
    });
    expect(res.statusCode).toBe(200);
    return res.json().data;
  }

  async function createRoleAs(
    slug: string,
    name: string,
    permissions: Permission[],
    actorToken = superAdminToken,
  ) {
    const res = await api({
      method: 'POST',
      url: '/api/v1/roles',
      headers: { cookie: `token=${actorToken}` },
      payload: { slug, name, description: `RBAC test role ${slug}`, permissions },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json().data;
    createdRoleIds.add(created.id);
    return created as { id: string; slug: string; name: string; permissions: Permission[] };
  }

  async function cleanupTestData() {
    const staleRoles = await db
      .select({ id: roles.id })
      .from(roles)
      .where(like(roles.slug, 'rbac-test-%'));

    const allRoleIds = Array.from(new Set([...createdRoleIds, ...staleRoles.map((r) => r.id)]));
    const auditTargetIds = [...allRoleIds, ...CLEANUP_NPMS];

    if (auditTargetIds.length > 0) {
      await db.delete(rbacAuditLogs).where(inArray(rbacAuditLogs.targetId, auditTargetIds));
    }

    await db.delete(memberPermissions).where(inArray(memberPermissions.memberNpm, [...CLEANUP_NPMS]));
    await db.delete(memberRoles).where(inArray(memberRoles.memberNpm, [...CLEANUP_NPMS]));
    if (allRoleIds.length > 0) {
      await db.delete(memberRoles).where(inArray(memberRoles.roleId, allRoleIds));
      await db.delete(roles).where(inArray(roles.id, allRoleIds));
    }

    if (createdContentRequestIds.size > 0) {
      await db
        .delete(contentRequests)
        .where(inArray(contentRequests.id, Array.from(createdContentRequestIds)));
    }
    await db
      .delete(contentRequests)
      .where(inArray(contentRequests.authorNpm, [...CLEANUP_NPMS]));

    if (createdGalleryIds.size > 0) {
      await db
        .delete(galleryItems)
        .where(inArray(galleryItems.id, Array.from(createdGalleryIds)));
    }
    await db.delete(galleryItems).where(like(galleryItems.id, 'rbac-test-%'));

    if (createdAchievementIds.size > 0) {
      await db
        .delete(achievements)
        .where(inArray(achievements.id, Array.from(createdAchievementIds)));
    }
    await db.delete(achievements).where(like(achievements.id, 'rbac-test-%'));

    await db.delete(members).where(inArray(members.npm, [...CLEANUP_NPMS]));

    for (const npm of [...CLEANUP_NPMS, UNWHITELISTED_ENV_NPM]) {
      invalidateMemberAuthCache(npm);
    }
  }

  beforeAll(async () => {
    prevS3Endpoint = process.env.S3_ENDPOINT;
    delete process.env.S3_ENDPOINT;

    await ensureTestMembers();
    await cleanupTestData();

    const existingPrograms = await db.select({ id: programs.id }).from(programs).limit(1);
    const programId = existingPrograms[0]?.id ?? 'ilmu-komputer';

    // Prefix names with "Zzz" so ORDER BY name ASC keeps sibling suites picking Member One / Two first.
    await db.insert(members).values([
      {
        npm: NPM_ALICE,
        email: 'zzz.rbac.1@example.com',
        name: 'Zzz RBAC Member 1',
        namaPanggilan: 'RbacOne',
        programId,
        dateOfBirth: '2005-03-11',
        foto: DEFAULT_FOTO,
      },
      {
        npm: NPM_BOB,
        email: 'zzz.rbac.2@example.com',
        name: 'Zzz RBAC Member 2',
        namaPanggilan: 'RbacTwo',
        programId,
        dateOfBirth: '2005-08-17',
        foto: DEFAULT_FOTO,
      },
      {
        npm: NPM_CHARLIE,
        email: 'zzz.rbac.3@example.com',
        name: 'Zzz RBAC Member 3',
        namaPanggilan: 'RbacThree',
        programId,
        dateOfBirth: '2006-01-20',
        foto: DEFAULT_FOTO,
      },
      {
        npm: NPM_DANA,
        email: 'zzz.rbac.4@example.com',
        name: 'Zzz RBAC Member 4',
        namaPanggilan: 'RbacFour',
        programId,
        dateOfBirth: null,
        foto: DEFAULT_FOTO,
      },
    ]);

    app = createApp();
    await app.ready();
  });

  afterAll(async () => {
    await cleanupTestData();
    if (prevS3Endpoint !== undefined) {
      process.env.S3_ENDPOINT = prevS3Endpoint;
    }
    await app.close();
  });

  it('1. enforces granular permission boundaries on gallery, uploads, achievements, and peer PII', async () => {
    await setMemberAccess(NPM_ALICE, [], ['gallery:create']);

    const galleryId = 'rbac-test-gallery-1';
    const createRes = await api({
      method: 'POST',
      url: '/api/v1/gallery',
      headers: { cookie: `token=${aliceToken}` },
      payload: {
        id: galleryId,
        title: 'RBAC Gallery 1',
        alt: 'RBAC gallery alt',
        category: 'photo',
        isFeatured: false,
        image: { url: 'https://cdn.csui.dev/gallery/rbac-1.webp' },
        position: 0,
      },
    });
    expect(createRes.statusCode).toBe(201);
    createdGalleryIds.add(galleryId);

    const uploadBody = buildMultipartBody('rbac-gallery.webp', 'image/webp', WEBP_1X1);
    const uploadRes = await api({
      method: 'POST',
      url: '/api/v1/upload/gallery?id=rbac-test',
      headers: { cookie: `token=${aliceToken}`, 'content-type': uploadBody.contentType },
      payload: uploadBody.payload,
    });
    expect(uploadRes.statusCode).toBe(200);
    expect(uploadRes.json().data.key.startsWith('gallery/rbac-test-')).toBe(true);

    const deleteRes = await api({
      method: 'DELETE',
      url: `/api/v1/gallery/${galleryId}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(deleteRes.statusCode).toBe(403);

    const achRes = await api({
      method: 'POST',
      url: '/api/v1/achievements',
      headers: { cookie: `token=${aliceToken}` },
      payload: { id: 'rbac-test-ach-denied', title: 'Denied Achievement', year: 2026, isFeatured: false },
    });
    expect(achRes.statusCode).toBe(403);

    const peerRes = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(peerRes.statusCode).toBe(200);
    expect(peerRes.json().data.email).toBe('zzz.rbac.2@example.com');
    expect(peerRes.json().data).not.toHaveProperty('dateOfBirth');
  });

  it('2. computes hybrid additive union (role + direct) and invalidates member cache immediately on revoke', async () => {
    const programEditorRole = await createRoleAs(
      'rbac-test-program-editor',
      'Program Editor',
      ['programs:update'],
    );
    await setMemberAccess(NPM_ALICE, [programEditorRole.id], ['members:read_pii']);

    const programsRes = await api({ method: 'GET', url: '/api/v1/programs' });
    expect(programsRes.statusCode).toBe(200);
    const targetProgram = programsRes.json().data[0] as { id: string; description: string };

    const updateProgRes = await api({
      method: 'PUT',
      url: `/api/v1/programs/${targetProgram.id}`,
      headers: { cookie: `token=${aliceToken}` },
      payload: { description: targetProgram.description },
    });
    expect(updateProgRes.statusCode).toBe(200);

    // Reading peer via optionalAuth() also warms memberAuthCache for NPM_ALICE with members:read_pii.
    const peerWithPii = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(peerWithPii.statusCode).toBe(200);
    expect(peerWithPii.json().data.dateOfBirth).toBe('2005-08-17');

    // Revoke direct members:read_pii while keeping role programs:update.
    await setMemberAccess(NPM_ALICE, [programEditorRole.id], []);

    const peerAfterRevoke = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(peerAfterRevoke.statusCode).toBe(200);
    expect(peerAfterRevoke.json().data).not.toHaveProperty('dateOfBirth');

    const updateProgStillWorks = await api({
      method: 'PUT',
      url: `/api/v1/programs/${targetProgram.id}`,
      headers: { cookie: `token=${aliceToken}` },
      payload: { description: targetProgram.description },
    });
    expect(updateProgStillWorks.statusCode).toBe(200);
  });

  it('3. invalidates assigned members auth and optionalAuth caches immediately when a role is edited', async () => {
    const customRole = await createRoleAs(
      'rbac-test-role-edit-cache',
      'Media and PII Role',
      ['gallery:create', 'members:read_pii'],
    );
    await setMemberAccess(NPM_ALICE, [customRole.id], []);

    const galleryId = 'rbac-test-gallery-role-edit';
    const beforeGallery = await api({
      method: 'POST',
      url: '/api/v1/gallery',
      headers: { cookie: `token=${aliceToken}` },
      payload: {
        id: galleryId,
        title: 'Role Edit Cache Gallery',
        alt: 'Role edit cache alt',
        category: 'photo',
        isFeatured: false,
        image: { url: 'https://cdn.csui.dev/gallery/rbac-role-edit.webp' },
      },
    });
    expect(beforeGallery.statusCode).toBe(201);
    createdGalleryIds.add(galleryId);

    // Prime optionalAuth() TTL cache with members:read_pii.
    const beforePeer = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(beforePeer.statusCode).toBe(200);
    expect(beforePeer.json().data.dateOfBirth).toBe('2005-08-17');

    // Remove gallery:create and members:read_pii from the role.
    const updateRoleRes = await api({
      method: 'PUT',
      url: `/api/v1/roles/${customRole.id}`,
      headers: { cookie: `token=${superAdminToken}` },
      payload: { permissions: ['gallery:update'] },
    });
    expect(updateRoleRes.statusCode).toBe(200);

    const afterGallery = await api({
      method: 'POST',
      url: '/api/v1/gallery',
      headers: { cookie: `token=${aliceToken}` },
      payload: {
        id: 'rbac-test-gallery-role-edit-2',
        title: 'Should Fail',
        alt: 'Should fail alt',
        category: 'photo',
        isFeatured: false,
        image: { url: 'https://cdn.csui.dev/gallery/rbac-role-edit-2.webp' },
      },
    });
    expect(afterGallery.statusCode).toBe(403);

    const afterPeer = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(afterPeer.statusCode).toBe(200);
    expect(afterPeer.json().data).not.toHaveProperty('dateOfBirth');
  });

  it('4. returns 409 on duplicate role slug (POST/PUT) and 400 on unknown permission keys', async () => {
    const firstRole = await createRoleAs('rbac-test-dup-one', 'Duplicate One', ['gallery:create']);
    const secondRole = await createRoleAs('rbac-test-dup-two', 'Duplicate Two', ['gallery:update']);

    const dupCreateRes = await api({
      method: 'POST',
      url: '/api/v1/roles',
      headers: { cookie: `token=${superAdminToken}` },
      payload: {
        slug: 'rbac-test-dup-one',
        name: 'Duplicate Attempt',
        permissions: ['gallery:create'],
      },
    });
    expect(dupCreateRes.statusCode).toBe(409);
    expect(dupCreateRes.json()).toEqual({ error: 'Role slug already exists' });

    const dupUpdateRes = await api({
      method: 'PUT',
      url: `/api/v1/roles/${secondRole.id}`,
      headers: { cookie: `token=${superAdminToken}` },
      payload: { slug: 'rbac-test-dup-one' },
    });
    expect(dupUpdateRes.statusCode).toBe(409);
    expect(dupUpdateRes.json()).toEqual({ error: 'Role slug already exists' });

    const badCreatePerm = await api({
      method: 'POST',
      url: '/api/v1/roles',
      headers: { cookie: `token=${superAdminToken}` },
      payload: {
        slug: 'rbac-test-bad-perm',
        name: 'Bad Perm',
        permissions: ['gallery:nuke'],
      },
    });
    expect(badCreatePerm.statusCode).toBe(400);

    const badUpdatePerm = await api({
      method: 'PUT',
      url: `/api/v1/roles/${firstRole.id}`,
      headers: { cookie: `token=${superAdminToken}` },
      payload: { permissions: ['unknown:permission'] },
    });
    expect(badUpdatePerm.statusCode).toBe(400);

    const badAccessPerm = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_ALICE}/access`,
      headers: { cookie: `token=${superAdminToken}` },
      payload: { roleIds: [], directPermissions: ['gallery:nuke'] },
    });
    expect(badAccessPerm.statusCode).toBe(400);

    const badRoleId = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_ALICE}/access`,
      headers: { cookie: `token=${superAdminToken}` },
      payload: { roleIds: ['00000000-0000-0000-0000-000000000000'], directPermissions: [] },
    });
    expect(badRoleId.statusCode).toBe(400);
  });

  it('5. denies whitelist/superadmin privileges to an unwhitelisted NPM present in ADMIN_NPM_LIST', async () => {
    ADMIN_NPM_LIST.push(UNWHITELISTED_ENV_NPM);
    const ghostToken = signToken({ nama: 'Unwhitelisted Env Admin', npm: UNWHITELISTED_ENV_NPM });

    try {
      const meRes = await api({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: `token=${ghostToken}` },
      });
      expect(meRes.statusCode).toBe(200);
      expect(meRes.json().data).toMatchObject({
        npm: UNWHITELISTED_ENV_NPM,
        isWhitelisted: false,
        isSuperAdmin: false,
        roles: [],
        permissions: [],
      });

      const createRoleRes = await api({
        method: 'POST',
        url: '/api/v1/roles',
        headers: { cookie: `token=${ghostToken}` },
        payload: {
          slug: 'rbac-test-ghost-should-fail',
          name: 'Should Fail',
          permissions: ['gallery:create'],
        },
      });
      expect(createRoleRes.statusCode).toBe(403);

      const memberReadRes = await api({
        method: 'GET',
        url: `/api/v1/members/${NPM_BOB}`,
        headers: { cookie: `token=${ghostToken}` },
      });
      expect(memberReadRes.statusCode).toBe(200);
      expect(memberReadRes.json().data).not.toHaveProperty('email');
      expect(memberReadRes.json().data).not.toHaveProperty('dateOfBirth');
    } finally {
      const idx = ADMIN_NPM_LIST.indexOf(UNWHITELISTED_ENV_NPM);
      if (idx !== -1) ADMIN_NPM_LIST.splice(idx, 1);
      invalidateMemberAuthCache(UNWHITELISTED_ENV_NPM);
    }
  });

  it('6. enforces strict subset anti-escalation on roles and member access management', async () => {
    await setMemberAccess(NPM_CHARLIE, [], [
      'roles:read',
      'roles:create',
      'roles:update',
      'roles:delete',
      'members:assign_access',
      'gallery:create',
    ]);

    const privilegedRole = await createRoleAs(
      'rbac-test-course-deleter',
      'Course Deleter',
      ['courses:delete', 'gallery:create'],
    );
    await setMemberAccess(NPM_DANA, [privilegedRole.id], []);
    await setMemberAccess(NPM_ALICE, [], []);

    // Cannot create a role containing a permission caller lacks (members:delete).
    const escalateCreate = await api({
      method: 'POST',
      url: '/api/v1/roles',
      headers: { cookie: `token=${charlieToken}` },
      payload: {
        slug: 'rbac-test-escalate-create',
        name: 'Escalate Create',
        permissions: ['members:delete'],
      },
    });
    expect(escalateCreate.statusCode).toBe(403);

    // Cannot update an existing role that holds courses:delete, even if proposed body only has gallery:create.
    const escalateUpdate = await api({
      method: 'PUT',
      url: `/api/v1/roles/${privilegedRole.id}`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { permissions: ['gallery:create'] },
    });
    expect(escalateUpdate.statusCode).toBe(403);

    // Cannot delete an existing role that holds courses:delete.
    const escalateDelete = await api({
      method: 'DELETE',
      url: `/api/v1/roles/${privilegedRole.id}?force=true`,
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(escalateDelete.statusCode).toBe(403);

    // Cannot modify own access, even with permissions already held.
    const selfModify = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_CHARLIE}/access`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { roleIds: [], directPermissions: ['gallery:create'] },
    });
    expect(selfModify.statusCode).toBe(403);

    // Cannot modify a peer who holds courses:delete, even to strip it down to [].
    const peerModifyHigher = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_DANA}/access`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { roleIds: [], directPermissions: [] },
    });
    expect(peerModifyHigher.statusCode).toBe(403);

    // Cannot grant a peer a role or direct permission caller does not hold.
    const grantHigherRole = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_ALICE}/access`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { roleIds: [privilegedRole.id], directPermissions: [] },
    });
    expect(grantHigherRole.statusCode).toBe(403);

    const grantHigherDirect = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_ALICE}/access`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { roleIds: [], directPermissions: ['members:delete'] },
    });
    expect(grantHigherDirect.statusCode).toBe(403);

    // Strict subset role creation, assignment, and deletion succeed for non-Super Admin.
    const subsetRole = await createRoleAs(
      'rbac-test-charlie-subset',
      'Charlie Subset',
      ['gallery:create'],
      charlieToken,
    );
    const assignSubset = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_ALICE}/access`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { roleIds: [subsetRole.id], directPermissions: [] },
    });
    expect(assignSubset.statusCode).toBe(200);

    const deleteSubset = await api({
      method: 'DELETE',
      url: `/api/v1/roles/${subsetRole.id}?force=true`,
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(deleteSubset.statusCode).toBe(200);
  });

  it('7. protects env Super Admin from deletion by anyone and from profile/access edits by non-Super Admins', async () => {
    await setMemberAccess(NPM_CHARLIE, [], [
      'members:update',
      'members:delete',
      'members:assign_access',
    ]);

    const deleteByDelegated = await api({
      method: 'DELETE',
      url: `/api/v1/members/${ENV_SUPERADMIN_NPM}`,
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(deleteByDelegated.statusCode).toBe(403);

    const deleteBySuperAdmin = await api({
      method: 'DELETE',
      url: `/api/v1/members/${ENV_SUPERADMIN_NPM}`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(deleteBySuperAdmin.statusCode).toBe(403);

    const updateByNonSuper = await api({
      method: 'PUT',
      url: `/api/v1/members/${ENV_SUPERADMIN_NPM}`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { nama_panggilan: 'Tampered' },
    });
    expect(updateByNonSuper.statusCode).toBe(403);

    const accessByNonSuper = await api({
      method: 'PUT',
      url: `/api/v1/members/${ENV_SUPERADMIN_NPM}/access`,
      headers: { cookie: `token=${charlieToken}` },
      payload: { roleIds: [], directPermissions: [] },
    });
    expect(accessByNonSuper.statusCode).toBe(403);
  });

  it('8. blocks deleting an assigned role unless force=true, then unassigns and invalidates caches', async () => {
    const inUseRole = await createRoleAs(
      'rbac-test-in-use',
      'In-Use Role',
      ['gallery:create', 'members:read_pii'],
    );
    await setMemberAccess(NPM_ALICE, [inUseRole.id], []);

    // Warm optionalAuth() cache and verify active permissions.
    const peerBefore = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(peerBefore.statusCode).toBe(200);
    expect(peerBefore.json().data.dateOfBirth).toBe('2005-08-17');

    const conflictDelete = await api({
      method: 'DELETE',
      url: `/api/v1/roles/${inUseRole.id}`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(conflictDelete.statusCode).toBe(409);
    expect(conflictDelete.json()).toMatchObject({
      error: 'Role is currently assigned to members',
      assignedMemberCount: 1,
    });

    const forceDelete = await api({
      method: 'DELETE',
      url: `/api/v1/roles/${inUseRole.id}?force=true`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(forceDelete.statusCode).toBe(200);
    expect(forceDelete.json()).toEqual({ data: { id: inUseRole.id } });

    const accessAfter = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_ALICE}/access`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(accessAfter.statusCode).toBe(200);
    expect(accessAfter.json().data.roleIds).toEqual([]);
    expect(accessAfter.json().data.effectivePermissions).toEqual([]);

    const galleryAfter = await api({
      method: 'POST',
      url: '/api/v1/gallery',
      headers: { cookie: `token=${aliceToken}` },
      payload: {
        id: 'rbac-test-gallery-after-force-delete',
        title: 'Denied After Force Delete',
        alt: 'Denied alt',
        category: 'photo',
        isFeatured: false,
        image: { url: 'https://cdn.csui.dev/gallery/rbac-after-force.webp' },
      },
    });
    expect(galleryAfter.statusCode).toBe(403);

    const peerAfter = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(peerAfter.statusCode).toBe(200);
    expect(peerAfter.json().data).not.toHaveProperty('dateOfBirth');
  });

  it('9. separates content_requests:read_all (read-only inbox) from content_requests:manage (moderation)', async () => {
    // Insert with status='closed' so split-requests-api.test.ts openContentRequests counts stay isolated.
    const [inserted] = await db
      .insert(contentRequests)
      .values({
        authorNpm: NPM_BOB,
        contentType: 'gallery',
        title: 'RBAC Inbox Scope Verification Thread',
        description: 'Submitted by Bob for read_all vs manage checks.',
        status: 'closed',
      })
      .returning({ id: contentRequests.id });
    const otherId = inserted.id;
    createdContentRequestIds.add(otherId);

    await setMemberAccess(NPM_ALICE, [], ['content_requests:read_all']);

    const listRes = await api({
      method: 'GET',
      url: '/api/v1/content-requests?search=RBAC%20Inbox%20Scope%20Verification',
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json().data as Array<{ id: number }>).some((item) => item.id === otherId)).toBe(true);

    const detailRes = await api({
      method: 'GET',
      url: `/api/v1/content-requests/${otherId}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().data.id).toBe(otherId);

    const statusDenied = await api({
      method: 'PUT',
      url: `/api/v1/content-requests/${otherId}`,
      headers: { cookie: `token=${aliceToken}` },
      payload: { status: 'resolved' },
    });
    expect(statusDenied.statusCode).toBe(403);

    const replyDenied = await api({
      method: 'POST',
      url: `/api/v1/content-requests/${otherId}/messages`,
      headers: { cookie: `token=${aliceToken}` },
      payload: { body: 'Unauthorized staff reply attempt' },
    });
    expect(replyDenied.statusCode).toBe(403);

    const deleteDenied = await api({
      method: 'DELETE',
      url: `/api/v1/content-requests/${otherId}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(deleteDenied.statusCode).toBe(403);

    // Grant content_requests:manage and verify moderation actions succeed.
    await setMemberAccess(NPM_ALICE, [], ['content_requests:manage']);

    const statusAllowed = await api({
      method: 'PUT',
      url: `/api/v1/content-requests/${otherId}`,
      headers: { cookie: `token=${aliceToken}` },
      payload: { status: 'resolved' },
    });
    expect(statusAllowed.statusCode).toBe(200);
    expect(statusAllowed.json().data.status).toBe('resolved');

    const replyAllowed = await api({
      method: 'POST',
      url: `/api/v1/content-requests/${otherId}/messages`,
      headers: { cookie: `token=${aliceToken}` },
      payload: { body: 'Handled by moderator.' },
    });
    expect(replyAllowed.statusCode).toBe(201);
    expect(replyAllowed.json().data.authorRole).toBe('admin');

    const deleteAllowed = await api({
      method: 'DELETE',
      url: `/api/v1/content-requests/${otherId}`,
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(deleteAllowed.statusCode).toBe(200);
    createdContentRequestIds.delete(otherId);
  });

  it('10. scopes /api/v1/admin/stats by domain permissions and records accurate RBAC audit logs', async () => {
    await setMemberAccess(NPM_ALICE, [], []);
    const noStatsRes = await api({
      method: 'GET',
      url: '/api/v1/admin/stats',
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(noStatsRes.statusCode).toBe(403);

    await setMemberAccess(NPM_ALICE, [], ['gallery:create']);
    const scopedStatsRes = await api({
      method: 'GET',
      url: '/api/v1/admin/stats',
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(scopedStatsRes.statusCode).toBe(200);
    const scopedStats = scopedStatsRes.json().data as Record<string, unknown>;
    expect(Object.keys(scopedStats)).toEqual(['galleryItems']);
    expect(scopedStats.galleryItems).toEqual(expect.any(Number));
    expect(scopedStats).not.toHaveProperty('members');
    expect(scopedStats).not.toHaveProperty('programs');

    const auditDenied = await api({
      method: 'GET',
      url: '/api/v1/rbac/audit-logs',
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(auditDenied.statusCode).toBe(403);

    const auditRole = await createRoleAs('rbac-test-audit-role', 'Audit Role', ['gallery:create']);
    const updateAuditRoleRes = await api({
      method: 'PUT',
      url: `/api/v1/roles/${auditRole.id}`,
      headers: { cookie: `token=${superAdminToken}` },
      payload: { permissions: ['gallery:create', 'gallery:update'] },
    });
    expect(updateAuditRoleRes.statusCode).toBe(200);

    await setMemberAccess(NPM_ALICE, [auditRole.id], []);

    const forceDeleteRes = await api({
      method: 'DELETE',
      url: `/api/v1/roles/${auditRole.id}?force=true`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(forceDeleteRes.statusCode).toBe(200);

    const logsRes = await api({
      method: 'GET',
      url: `/api/v1/rbac/audit-logs?limit=25&actorNpm=${ENV_SUPERADMIN_NPM}`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(logsRes.statusCode).toBe(200);
    const entries = logsRes.json().data as RbacAuditLog[];

    const roleCreated = entries.find(
      (entry) => entry.action === 'role.created' && entry.targetId === auditRole.id,
    );
    expect(roleCreated).toBeDefined();
    expect(roleCreated?.beforeState).toBeNull();
    expect(roleCreated?.afterState).toMatchObject({
      id: auditRole.id,
      slug: 'rbac-test-audit-role',
      permissions: ['gallery:create'],
    });

    const roleUpdated = entries.find(
      (entry) => entry.action === 'role.updated' && entry.targetId === auditRole.id,
    );
    expect(roleUpdated).toBeDefined();
    expect(roleUpdated?.beforeState).toMatchObject({
      permissions: ['gallery:create'],
    });
    expect(roleUpdated?.afterState).toMatchObject({
      permissions: ['gallery:create', 'gallery:update'],
    });

    const accessUpdated = entries.find(
      (entry) =>
        entry.action === 'member_access.updated' &&
        entry.targetId === NPM_ALICE &&
        Array.isArray(entry.afterState?.roleIds) &&
        entry.afterState.roleIds.includes(auditRole.id),
    );
    expect(accessUpdated).toBeDefined();
    expect(accessUpdated?.beforeState).toMatchObject({
      roleIds: [],
      directPermissions: ['gallery:create'],
      effectivePermissions: ['gallery:create'],
    });
    expect(accessUpdated?.afterState).toMatchObject({
      roleIds: [auditRole.id],
      directPermissions: [],
      effectivePermissions: ['gallery:create', 'gallery:update'],
    });

    const roleDeleted = entries.find(
      (entry) => entry.action === 'role.deleted' && entry.targetId === auditRole.id,
    );
    expect(roleDeleted).toBeDefined();
    expect(roleDeleted?.beforeState).toMatchObject({
      id: auditRole.id,
      slug: 'rbac-test-audit-role',
      assignedMemberCount: 1,
      affectedNpms: [NPM_ALICE],
    });
    expect(roleDeleted?.afterState).toBeNull();

    // Verify delegated rbac_audit:read grants audit log access without Super Admin.
    await setMemberAccess(NPM_ALICE, [], ['rbac_audit:read']);
    const delegatedAuditRes = await api({
      method: 'GET',
      url: '/api/v1/rbac/audit-logs?targetType=role&limit=5',
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(delegatedAuditRes.statusCode).toBe(200);
    expect(Array.isArray(delegatedAuditRes.json().data)).toBe(true);
  });

  it('11. strips dateOfBirth from POST/PUT /members responses and blocks unauthorized dateOfBirth overwrites without members:read_pii', async () => {
    await setMemberAccess(NPM_CHARLIE, [], ['members:create', 'members:update']);

    // Empty PUT must not leak target dateOfBirth in response.
    const emptyPutRes = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${charlieToken}` },
      payload: {},
    });
    expect(emptyPutRes.statusCode).toBe(200);
    expect(emptyPutRes.json().data).not.toHaveProperty('dateOfBirth');

    // PUT with dateOfBirth: null must not erase target member's stored date_of_birth.
    const wipeAttemptRes = await api({
      method: 'PUT',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${charlieToken}` },
      payload: {
        name: 'Zzz RBAC Member 2 Updated',
        dateOfBirth: null,
      },
    });
    expect(wipeAttemptRes.statusCode).toBe(200);
    expect(wipeAttemptRes.json().data.name).toBe('Zzz RBAC Member 2 Updated');
    expect(wipeAttemptRes.json().data).not.toHaveProperty('dateOfBirth');

    const verifyBobRes = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_BOB}`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(verifyBobRes.statusCode).toBe(200);
    expect(verifyBobRes.json().data.name).toBe('Zzz RBAC Member 2 Updated');
    expect(verifyBobRes.json().data.dateOfBirth).toBe('2005-08-17');

    // POST /members without members:read_pii must not return dateOfBirth in the 201 response.
    const programsRes = await api({ method: 'GET', url: '/api/v1/programs' });
    expect(programsRes.statusCode).toBe(200);
    const programId = (programsRes.json().data[0] as { id: string }).id;

    const createRes = await api({
      method: 'POST',
      url: '/api/v1/members',
      headers: { cookie: `token=${charlieToken}` },
      payload: {
        npm: NPM_CREATED,
        email: 'zzz.rbac.created@example.com',
        name: 'Zzz RBAC Created Member',
        nama_panggilan: 'RbacCreated',
        programId,
        dateOfBirth: '2004-05-06',
        instagram: '',
        line: '',
        github: '',
        linkedin: '',
        deskripsi: '',
        niche: '',
        quotes: '',
        foto: DEFAULT_FOTO,
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.json().data.npm).toBe(NPM_CREATED);
    expect(createRes.json().data).not.toHaveProperty('dateOfBirth');

    const verifyCreatedRes = await api({
      method: 'GET',
      url: `/api/v1/members/${NPM_CREATED}`,
      headers: { cookie: `token=${superAdminToken}` },
    });
    expect(verifyCreatedRes.statusCode).toBe(200);
    expect(verifyCreatedRes.json().data.dateOfBirth).toBe('2004-05-06');
  });

  it('12) dev-only auth endpoints fail closed when disabled or in production, and issue sessions in dev mode', async () => {
    const prevEnable = process.env.ENABLE_DEV_AUTH;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      delete process.env.ENABLE_DEV_AUTH;
      process.env.NODE_ENV = 'test';

      const disabledListRes = await api({ method: 'GET', url: '/api/v1/auth/dev-accounts' });
      expect(disabledListRes.statusCode).toBe(404);

      const disabledLoginRes = await api({
        method: 'POST',
        url: '/api/v1/auth/dev-login',
        payload: { npm: ENV_SUPERADMIN_NPM },
      });
      expect(disabledLoginRes.statusCode).toBe(404);

      process.env.ENABLE_DEV_AUTH = 'true';
      process.env.NODE_ENV = 'production';

      const prodListRes = await api({ method: 'GET', url: '/api/v1/auth/dev-accounts' });
      expect(prodListRes.statusCode).toBe(404);

      const prodLoginRes = await api({
        method: 'POST',
        url: '/api/v1/auth/dev-login',
        payload: { npm: ENV_SUPERADMIN_NPM },
      });
      expect(prodLoginRes.statusCode).toBe(404);

      process.env.NODE_ENV = 'test';
      const enabledListRes = await api({ method: 'GET', url: '/api/v1/auth/dev-accounts' });
      expect(enabledListRes.statusCode).toBe(200);
      expect(Array.isArray(enabledListRes.json().data)).toBe(true);

      const loginSuperRes = await api({
        method: 'POST',
        url: '/api/v1/auth/dev-login',
        payload: { npm: ENV_SUPERADMIN_NPM },
      });
      expect(loginSuperRes.statusCode).toBe(200);
      expect(loginSuperRes.json().data.user.isSuperAdmin).toBe(true);
      expect(loginSuperRes.json().data.user.permissions.length).toBe(29);
      const setCookies = String(loginSuperRes.headers['set-cookie'] ?? '');
      expect(setCookies).toContain('token=');
      expect(setCookies).toContain('zenith_dev=1');

      const devLogoutRes = await api({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: { cookie: 'zenith_dev=1' },
      });
      expect(devLogoutRes.statusCode).toBe(200);
      expect(devLogoutRes.json().data.logoutUrl).toBe('http://localhost:5173/login');

      const unregisteredRes = await api({
        method: 'POST',
        url: '/api/v1/auth/dev-login',
        payload: { npm: '0000000000' },
      });
      expect(unregisteredRes.statusCode).toBe(403);
      expect(unregisteredRes.json().redirect).toBe('/access-denied');
    } finally {
      if (prevEnable === undefined) delete process.env.ENABLE_DEV_AUTH;
      else process.env.ENABLE_DEV_AUTH = prevEnable;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it('13) enriches GET /roles/:id members and serves filtered GET /rbac/members without PII', async () => {
    const createRoleRes = await api({
      method: 'POST',
      url: '/api/v1/roles',
      headers: { cookie: `token=${superAdminToken}` },
      payload: {
        slug: 'rbac-test-tracked-role',
        name: 'RBAC Tracked Role',
        description: 'Role for member tracking tests',
        permissions: ['gallery:create', 'gallery:update'],
      },
    });
    expect(createRoleRes.statusCode).toBe(201);
    const trackedRole = createRoleRes.json().data as { id: string };
    createdRoleIds.add(trackedRole.id);

    await setMemberAccess(NPM_ALICE, [trackedRole.id], []);
    await setMemberAccess(NPM_BOB, [], ['programs:create']);
    await setMemberAccess(NPM_CHARLIE, [], ['roles:read']);
    await setMemberAccess(NPM_DANA, [], []);

    // 1. Enriched GET /api/v1/roles/:id metadata
    const detailRes = await api({
      method: 'GET',
      url: `/api/v1/roles/${trackedRole.id}`,
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(detailRes.statusCode).toBe(200);
    const detailMembers = detailRes.json().data.members as Array<{
      npm: string;
      name: string;
      nama_panggilan: string;
      major?: string;
      isSuperAdmin?: boolean;
      assignedAt?: number;
      assignedBy?: { npm: string; name: string } | null;
    }>;
    const aliceEntry = detailMembers.find((m) => m.npm === NPM_ALICE);
    expect(aliceEntry).toBeDefined();
    expect(typeof aliceEntry?.major).toBe('string');
    expect(aliceEntry?.major?.length).toBeGreaterThan(0);
    expect(aliceEntry?.isSuperAdmin).toBe(false);
    expect(typeof aliceEntry?.assignedAt).toBe('number');
    expect(aliceEntry?.assignedBy?.npm).toBe(ENV_SUPERADMIN_NPM);
    expect(aliceEntry).not.toHaveProperty('email');
    expect(aliceEntry).not.toHaveProperty('dateOfBirth');

    // 2. Auth & permission gating on GET /api/v1/rbac/members
    const unauthRes = await api({ method: 'GET', url: '/api/v1/rbac/members' });
    expect(unauthRes.statusCode).toBe(401);

    const forbiddenRes = await api({
      method: 'GET',
      url: '/api/v1/rbac/members',
      headers: { cookie: `token=${aliceToken}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Caller with roles:read succeeds and sees elevated members without PII
    const listAllRes = await api({
      method: 'GET',
      url: '/api/v1/rbac/members?limit=100',
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(listAllRes.statusCode).toBe(200);
    const allTracked = listAllRes.json().data as Array<{
      npm: string;
      isSuperAdmin: boolean;
      roles: Array<{ id: string; slug: string; name: string }>;
      directPermissions: Permission[];
      effectivePermissionCount: number;
    }>;

    const trackedNpms = new Set(allTracked.map((m) => m.npm));
    expect(trackedNpms.has(ENV_SUPERADMIN_NPM)).toBe(true);
    expect(trackedNpms.has(NPM_ALICE)).toBe(true);
    expect(trackedNpms.has(NPM_BOB)).toBe(true);
    expect(trackedNpms.has(NPM_CHARLIE)).toBe(true);
    expect(trackedNpms.has(NPM_DANA)).toBe(false);

    for (const item of allTracked) {
      expect(item).not.toHaveProperty('email');
      expect(item).not.toHaveProperty('dateOfBirth');
    }

    const trackedSuper = allTracked.find((m) => m.npm === ENV_SUPERADMIN_NPM);
    expect(trackedSuper?.isSuperAdmin).toBe(true);
    expect(trackedSuper?.effectivePermissionCount).toBe(29);

    const trackedAlice = allTracked.find((m) => m.npm === NPM_ALICE);
    expect(trackedAlice?.roles.map((r) => r.id)).toEqual([trackedRole.id]);
    expect(trackedAlice?.effectivePermissionCount).toBe(2);

    // 3. Filtering by roleId, accessType, search, and pagination
    const byRoleRes = await api({
      method: 'GET',
      url: `/api/v1/rbac/members?roleId=${trackedRole.id}`,
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(byRoleRes.statusCode).toBe(200);
    expect(byRoleRes.json().data.map((m: { npm: string }) => m.npm)).toEqual([NPM_ALICE]);

    const bySuperRes = await api({
      method: 'GET',
      url: '/api/v1/rbac/members?accessType=superadmin',
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(bySuperRes.statusCode).toBe(200);
    expect(bySuperRes.json().data.every((m: { isSuperAdmin: boolean }) => m.isSuperAdmin)).toBe(
      true,
    );

    const byDirectSearchRes = await api({
      method: 'GET',
      url: `/api/v1/rbac/members?accessType=direct&search=${NPM_BOB}`,
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(byDirectSearchRes.statusCode).toBe(200);
    expect(byDirectSearchRes.json().data).toHaveLength(1);
    expect(byDirectSearchRes.json().data[0].npm).toBe(NPM_BOB);
    expect(byDirectSearchRes.json().data[0].directPermissions).toEqual(['programs:create']);

    // Caller with members:assign_access (without roles:read) is also permitted
    await setMemberAccess(NPM_CHARLIE, [], ['members:assign_access']);
    const assignAccessRes = await api({
      method: 'GET',
      url: '/api/v1/rbac/members?page=1&limit=2',
      headers: { cookie: `token=${charlieToken}` },
    });
    expect(assignAccessRes.statusCode).toBe(200);
    expect(assignAccessRes.json().data.length).toBeLessThanOrEqual(2);
    expect(assignAccessRes.json().limit).toBe(2);
  });
});
