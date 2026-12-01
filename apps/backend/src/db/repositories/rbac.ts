import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import {
  computeEffectivePermissions,
  PERMISSIONS,
  type AuthRoleSummary,
  type MemberAccess,
  type MemberAccessUpdate,
  type Permission,
  type RbacAuditLog,
  type RbacAuditTargetType,
  type RbacMemberAccessFilterType,
  type RbacTrackedMember,
  type RoleAssignedMember,
  type RoleCreate,
  type RoleDetail,
  type RoleSummary,
  type RoleUpdate,
} from '@zenith/shared';
import { ADMIN_NPM_LIST } from '../../config/auth.js';
import { db, type DbExecutor } from '../client.js';
import {
  memberPermissions,
  memberRoles,
  members,
  programs,
  rbacAuditLogs,
  rolePermissions,
  roles,
} from '../schema.js';

function sortCanonicalPermissions(perms: Iterable<Permission>): Permission[] {
  const granted = new Set<Permission>(perms);
  return PERMISSIONS.filter((permission) => granted.has(permission));
}

async function fetchRolePermissionsMap(
  roleIds: string[],
  executor: DbExecutor = db,
): Promise<Map<string, Permission[]>> {
  const permsByRole = new Map<string, Permission[]>();
  if (roleIds.length === 0) return permsByRole;

  const rpRows = await executor
    .select({
      roleId: rolePermissions.roleId,
      permission: rolePermissions.permission,
    })
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleId, roleIds));

  for (const row of rpRows) {
    const list = permsByRole.get(row.roleId) ?? [];
    list.push(row.permission);
    permsByRole.set(row.roleId, list);
  }
  return permsByRole;
}

async function hydrateRoleSummaries(
  roleRows: (typeof roles.$inferSelect)[],
  executor: DbExecutor = db,
): Promise<RoleSummary[]> {
  if (roleRows.length === 0) return [];

  const roleIds = roleRows.map((row) => row.id);
  const [permsByRole, countRows] = await Promise.all([
    fetchRolePermissionsMap(roleIds, executor),
    executor
      .select({
        roleId: memberRoles.roleId,
        memberCount: sql<number>`count(*)::int`,
      })
      .from(memberRoles)
      .where(inArray(memberRoles.roleId, roleIds))
      .groupBy(memberRoles.roleId),
  ]);

  const countsByRole = new Map<string, number>();
  for (const row of countRows) {
    countsByRole.set(row.roleId, Number(row.memberCount ?? 0));
  }

  return roleRows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    permissions: sortCanonicalPermissions(permsByRole.get(row.id) ?? []),
    memberCount: countsByRole.get(row.id) ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

function toRoleAuditState(role: {
  id: string;
  slug: string;
  name: string;
  description: string;
  permissions: Permission[];
}): Record<string, unknown> {
  return {
    id: role.id,
    slug: role.slug,
    name: role.name,
    description: role.description,
    permissions: role.permissions,
  };
}

async function insertAuditLog(
  tx: DbExecutor,
  entry: {
    actorNpm: string;
    action: string;
    targetType: RbacAuditTargetType;
    targetId: string;
    beforeState: Record<string, unknown> | null;
    afterState: Record<string, unknown> | null;
  },
): Promise<void> {
  await tx.insert(rbacAuditLogs).values({
    actorNpm: entry.actorNpm || null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    beforeState: entry.beforeState,
    afterState: entry.afterState,
  });
}

/**
 * Loads a member's existence flag, assigned roles, and canonicalized role/direct permissions.
 */
export async function getMemberAccessSnapshot(
  npm: string,
  executor: DbExecutor = db,
): Promise<{
  exists: boolean;
  roles: AuthRoleSummary[];
  rolePermissions: Permission[];
  directPermissions: Permission[];
}> {
  if (!npm) {
    return {
      exists: false,
      roles: [],
      rolePermissions: [],
      directPermissions: [],
    };
  }

  const memberRows = await executor
    .select({ npm: members.npm })
    .from(members)
    .where(eq(members.npm, npm));

  if (memberRows.length === 0) {
    return {
      exists: false,
      roles: [],
      rolePermissions: [],
      directPermissions: [],
    };
  }

  const [assignedRoleRows, directPermRows] = await Promise.all([
    executor
      .select({
        id: roles.id,
        slug: roles.slug,
        name: roles.name,
      })
      .from(memberRoles)
      .innerJoin(roles, eq(memberRoles.roleId, roles.id))
      .where(eq(memberRoles.memberNpm, npm))
      .orderBy(asc(roles.name), asc(roles.id)),
    executor
      .select({ permission: memberPermissions.permission })
      .from(memberPermissions)
      .where(eq(memberPermissions.memberNpm, npm)),
  ]);

  const permsByRole = await fetchRolePermissionsMap(
    assignedRoleRows.map((row) => row.id),
    executor,
  );
  const rawRolePermissions = Array.from(permsByRole.values()).flat();

  return {
    exists: true,
    roles: assignedRoleRows,
    rolePermissions: sortCanonicalPermissions(rawRolePermissions),
    directPermissions: sortCanonicalPermissions(directPermRows.map((row) => row.permission)),
  };
}

/**
 * Resolves full member access metadata including env Super Admin status and effective permissions.
 */
export async function getMemberAccess(
  npm: string,
  executor: DbExecutor = db,
): Promise<MemberAccess | null> {
  const snapshot = await getMemberAccessSnapshot(npm, executor);
  if (!snapshot.exists) return null;

  const isSuperAdmin = ADMIN_NPM_LIST.includes(npm);
  return {
    npm,
    isSuperAdmin,
    roleIds: snapshot.roles.map((role) => role.id),
    directPermissions: snapshot.directPermissions,
    effectivePermissions: computeEffectivePermissions(
      isSuperAdmin,
      snapshot.rolePermissions,
      snapshot.directPermissions,
    ),
  };
}

/**
 * Lists all roles with canonically ordered permissions and assigned member counts.
 */
export async function getAllRolesWithCounts(executor: DbExecutor = db): Promise<RoleSummary[]> {
  const roleRows = await executor
    .select()
    .from(roles)
    .orderBy(asc(roles.name), asc(roles.id));
  return hydrateRoleSummaries(roleRows, executor);
}

/**
 * Batch-fetches role summaries for the given role IDs.
 */
export async function getRolesByIds(
  ids: string[],
  executor: DbExecutor = db,
): Promise<RoleSummary[]> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  const roleRows = await executor
    .select()
    .from(roles)
    .where(inArray(roles.id, uniqueIds))
    .orderBy(asc(roles.name), asc(roles.id));
  return hydrateRoleSummaries(roleRows, executor);
}

/**
 * Fetches a single role with its permissions and assigned member summaries.
 */
export async function getRoleDetailById(
  id: string,
  executor: DbExecutor = db,
): Promise<RoleDetail | null> {
  const rows = await executor.select().from(roles).where(eq(roles.id, id));
  const roleRow = rows[0];
  if (!roleRow) return null;

  const [summaries, assignedRows] = await Promise.all([
    hydrateRoleSummaries([roleRow], executor),
    executor
      .select({
        npm: members.npm,
        name: members.name,
        namaPanggilan: members.namaPanggilan,
        major: programs.name,
        assignedAt: memberRoles.assignedAt,
        assignedByNpm: memberRoles.assignedByNpm,
      })
      .from(memberRoles)
      .innerJoin(members, eq(memberRoles.memberNpm, members.npm))
      .leftJoin(programs, eq(members.programId, programs.id))
      .where(eq(memberRoles.roleId, id))
      .orderBy(asc(members.name), asc(members.npm)),
  ]);

  const summary = summaries[0];
  if (!summary) return null;

  const actorNpms = Array.from(
    new Set(
      assignedRows
        .map((row) => row.assignedByNpm)
        .filter((npm): npm is string => Boolean(npm)),
    ),
  );

  const actorNameByNpm = new Map<string, string>();
  if (actorNpms.length > 0) {
    const actorRows = await executor
      .select({ npm: members.npm, name: members.name })
      .from(members)
      .where(inArray(members.npm, actorNpms));
    for (const actorRow of actorRows) {
      actorNameByNpm.set(actorRow.npm, actorRow.name);
    }
  }

  return {
    ...summary,
    members: assignedRows.map((row) => {
      const assignedBy = row.assignedByNpm
        ? {
            npm: row.assignedByNpm,
            name: actorNameByNpm.get(row.assignedByNpm) ?? row.assignedByNpm,
          }
        : null;

      return {
        npm: row.npm,
        name: row.name,
        nama_panggilan: row.namaPanggilan,
        major: row.major ?? '',
        isSuperAdmin: ADMIN_NPM_LIST.includes(row.npm),
        assignedAt: row.assignedAt,
        assignedBy,
      };
    }),
  };
}

/**
 * Creates a role, assigns its permissions, and records a `role.created` audit log entry atomically.
 */
export async function createRole(input: RoleCreate, actorNpm: string): Promise<RoleDetail> {
  return db.transaction(async (tx) => {
    const id = randomUUID();
    const permissions = sortCanonicalPermissions(input.permissions);

    const [created] = await tx
      .insert(roles)
      .values({
        id,
        slug: input.slug,
        name: input.name,
        description: input.description ?? '',
      })
      .returning();

    if (permissions.length > 0) {
      await tx.insert(rolePermissions).values(
        permissions.map((permission) => ({
          roleId: id,
          permission,
        })),
      );
    }

    const detail: RoleDetail = {
      id: created.id,
      slug: created.slug,
      name: created.name,
      description: created.description,
      permissions,
      memberCount: 0,
      members: [],
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };

    await insertAuditLog(tx, {
      actorNpm,
      action: 'role.created',
      targetType: 'role',
      targetId: created.id,
      beforeState: null,
      afterState: toRoleAuditState(detail),
    });

    return detail;
  });
}

/**
 * Updates a role and its permissions atomically, returning affected member NPMs for cache invalidation.
 */
export async function updateRole(
  id: string,
  input: RoleUpdate,
  actorNpm: string,
): Promise<{ role: RoleDetail; affectedNpms: string[] } | null> {
  return db.transaction(async (tx) => {
    const existing = await getRoleDetailById(id, tx);
    if (!existing) return null;

    const beforeState = toRoleAuditState(existing);

    const set: Record<string, unknown> = {};
    if (input.slug !== undefined) set.slug = input.slug;
    if (input.name !== undefined) set.name = input.name;
    if (input.description !== undefined) set.description = input.description;

    if (Object.keys(set).length > 0 || input.permissions !== undefined) {
      set.updatedAt = sql`extract(epoch from now())::int`;
      await tx.update(roles).set(set).where(eq(roles.id, id));
    }

    if (input.permissions !== undefined) {
      const nextPermissions = sortCanonicalPermissions(input.permissions);
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, id));
      if (nextPermissions.length > 0) {
        await tx.insert(rolePermissions).values(
          nextPermissions.map((permission) => ({
            roleId: id,
            permission,
          })),
        );
      }
    }

    const updated = (await getRoleDetailById(id, tx))!;

    await insertAuditLog(tx, {
      actorNpm,
      action: 'role.updated',
      targetType: 'role',
      targetId: id,
      beforeState,
      afterState: toRoleAuditState(updated),
    });

    return {
      role: updated,
      affectedNpms: updated.members.map((member) => member.npm),
    };
  });
}

/**
 * Deletes a role atomically, guarding against in-use assignments unless `force` is enabled.
 */
export async function deleteRole(
  id: string,
  options: { force: boolean },
  actorNpm: string,
): Promise<
  | { status: 'not_found' }
  | { status: 'conflict'; assignedMemberCount: number }
  | { status: 'deleted'; affectedNpms: string[] }
> {
  return db.transaction(async (tx) => {
    const existing = await getRoleDetailById(id, tx);
    if (!existing) {
      return { status: 'not_found' };
    }

    if (existing.members.length > 0 && !options.force) {
      return { status: 'conflict', assignedMemberCount: existing.members.length };
    }

    // Delete member_roles before roles when forcing because member_roles.role_id uses ON DELETE RESTRICT.
    const deletedAssignments = options.force
      ? await tx
          .delete(memberRoles)
          .where(eq(memberRoles.roleId, id))
          .returning({ memberNpm: memberRoles.memberNpm })
      : [];
    const affectedNpms = deletedAssignments.map((row) => row.memberNpm);

    await tx.delete(roles).where(eq(roles.id, id));

    await insertAuditLog(tx, {
      actorNpm,
      action: 'role.deleted',
      targetType: 'role',
      targetId: id,
      beforeState: {
        ...toRoleAuditState(existing),
        assignedMemberCount: Math.max(existing.members.length, affectedNpms.length),
        affectedNpms,
      },
      afterState: null,
    });

    return { status: 'deleted', affectedNpms };
  });
}

/**
 * Replaces a member's assigned roles and direct permission grants transactionally with audit logging.
 */
export async function updateMemberAccess(
  npm: string,
  input: MemberAccessUpdate,
  actorNpm: string,
): Promise<{ exists: boolean; access?: MemberAccess }> {
  return db.transaction(async (tx) => {
    const beforeSnapshot = await getMemberAccessSnapshot(npm, tx);
    if (!beforeSnapshot.exists) {
      return { exists: false };
    }

    const isSuperAdmin = ADMIN_NPM_LIST.includes(npm);
    const nextRoleIds = Array.from(new Set(input.roleIds.filter(Boolean)));
    const nextDirectPermissions = sortCanonicalPermissions(input.directPermissions);

    const beforeEffectivePermissions = computeEffectivePermissions(
      isSuperAdmin,
      beforeSnapshot.rolePermissions,
      beforeSnapshot.directPermissions,
    );

    const beforeState = {
      roleIds: beforeSnapshot.roles.map((role) => role.id),
      directPermissions: beforeSnapshot.directPermissions,
      effectivePermissions: beforeEffectivePermissions,
    };

    await tx.delete(memberRoles).where(eq(memberRoles.memberNpm, npm));
    if (nextRoleIds.length > 0) {
      await tx.insert(memberRoles).values(
        nextRoleIds.map((roleId) => ({
          memberNpm: npm,
          roleId,
          assignedByNpm: actorNpm || null,
        })),
      );
    }

    await tx.delete(memberPermissions).where(eq(memberPermissions.memberNpm, npm));
    if (nextDirectPermissions.length > 0) {
      await tx.insert(memberPermissions).values(
        nextDirectPermissions.map((permission) => ({
          memberNpm: npm,
          permission,
          grantedByNpm: actorNpm || null,
        })),
      );
    }

    let afterRoleIds: string[] = [];
    let afterRolePermissions: Permission[] = [];
    if (nextRoleIds.length > 0) {
      const [assignedRoles, permsByRole] = await Promise.all([
        tx
          .select({ id: roles.id })
          .from(roles)
          .where(inArray(roles.id, nextRoleIds))
          .orderBy(asc(roles.name), asc(roles.id)),
        fetchRolePermissionsMap(nextRoleIds, tx),
      ]);
      afterRoleIds = assignedRoles.map((role) => role.id);
      afterRolePermissions = sortCanonicalPermissions(Array.from(permsByRole.values()).flat());
    }

    const effectivePermissions = computeEffectivePermissions(
      isSuperAdmin,
      afterRolePermissions,
      nextDirectPermissions,
    );

    const afterState = {
      roleIds: afterRoleIds,
      directPermissions: nextDirectPermissions,
      effectivePermissions,
    };

    await insertAuditLog(tx, {
      actorNpm,
      action: 'member_access.updated',
      targetType: 'member_access',
      targetId: npm,
      beforeState,
      afterState,
    });

    return {
      exists: true,
      access: {
        npm,
        isSuperAdmin,
        roleIds: afterRoleIds,
        directPermissions: nextDirectPermissions,
        effectivePermissions,
      },
    };
  });
}

/**
 * Returns paginated RBAC audit log entries ordered newest-first with optional actor details.
 */
export async function getRbacAuditLogs(
  params: {
    page?: number;
    limit?: number;
    targetType?: RbacAuditTargetType;
    actorNpm?: string;
  } = {},
): Promise<{
  data: RbacAuditLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(100, Math.max(1, params.limit ?? 20));
  const offset = (page - 1) * limit;

  const conditions: SQL[] = [];
  if (params.targetType !== undefined) {
    conditions.push(eq(rbacAuditLogs.targetType, params.targetType));
  }
  if (params.actorNpm !== undefined) {
    conditions.push(eq(rbacAuditLogs.actorNpm, params.actorNpm));
  }

  let countQuery = db.select({ total: sql<number>`count(*)::int` }).from(rbacAuditLogs).$dynamic();
  if (conditions.length > 0) countQuery = countQuery.where(and(...conditions));

  let rowsQuery = db
    .select({
      log: rbacAuditLogs,
      actorNpm: members.npm,
      actorName: members.name,
      actorNickname: members.namaPanggilan,
    })
    .from(rbacAuditLogs)
    .leftJoin(members, eq(rbacAuditLogs.actorNpm, members.npm))
    .$dynamic();
  if (conditions.length > 0) rowsQuery = rowsQuery.where(and(...conditions));

  const [countRows, rows] = await Promise.all([
    countQuery,
    rowsQuery
      .orderBy(desc(rbacAuditLogs.createdAt), desc(rbacAuditLogs.id))
      .limit(limit)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.total ?? 0);

  const data: RbacAuditLog[] = rows.map((row) => {
    const actor: RoleAssignedMember | undefined = row.actorNpm
      ? {
          npm: row.actorNpm,
          name: row.actorName ?? '',
          nama_panggilan: row.actorNickname ?? '',
        }
      : undefined;

    return {
      id: row.log.id,
      actorNpm: row.log.actorNpm ?? null,
      ...(actor ? { actor } : {}),
      action: row.log.action,
      targetType: row.log.targetType,
      targetId: row.log.targetId,
      beforeState: row.log.beforeState ?? null,
      afterState: row.log.afterState ?? null,
      createdAt: row.log.createdAt,
    };
  });

  return {
    data,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/**
 * Returns paginated elevated members (Super Admins, role holders, and direct permission holders)
 * without exposing PII fields such as `email` or `dateOfBirth`.
 */
export async function getRbacTrackedMembers(
  params: {
    page?: number;
    limit?: number;
    search?: string;
    roleId?: string;
    accessType?: RbacMemberAccessFilterType;
  } = {},
): Promise<{
  data: RbacTrackedMember[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(100, Math.max(1, params.limit ?? 20));
  const offset = (page - 1) * limit;
  const accessType: RbacMemberAccessFilterType = params.accessType ?? 'all';
  const roleId = params.roleId?.trim() || undefined;
  const search = params.search?.trim() || undefined;

  const roleHolderPromise = roleId
    ? db
        .selectDistinct({ npm: memberRoles.memberNpm })
        .from(memberRoles)
        .where(eq(memberRoles.roleId, roleId))
    : Promise.resolve(null);

  const superAdminSet = new Set(ADMIN_NPM_LIST.filter(Boolean));
  const needRoleHolders = accessType === 'all' || accessType === 'role';
  const needDirectHolders = accessType === 'all' || accessType === 'direct';

  const [roleFilterRows, allRoleHolderRows, directHolderRows] = await Promise.all([
    roleHolderPromise,
    needRoleHolders
      ? db.selectDistinct({ npm: memberRoles.memberNpm }).from(memberRoles)
      : Promise.resolve([]),
    needDirectHolders
      ? db.selectDistinct({ npm: memberPermissions.memberNpm }).from(memberPermissions)
      : Promise.resolve([]),
  ]);

  const typeNpms = new Set<string>();
  if (accessType === 'superadmin') {
    for (const npm of superAdminSet) typeNpms.add(npm);
  } else if (accessType === 'role') {
    for (const row of allRoleHolderRows) typeNpms.add(row.npm);
  } else if (accessType === 'direct') {
    for (const row of directHolderRows) typeNpms.add(row.npm);
  } else {
    for (const npm of superAdminSet) typeNpms.add(npm);
    for (const row of allRoleHolderRows) typeNpms.add(row.npm);
    for (const row of directHolderRows) typeNpms.add(row.npm);
  }

  let candidateNpms: string[];
  if (roleFilterRows !== null) {
    const roleHolderSet = new Set(roleFilterRows.map((row) => row.npm));
    candidateNpms = Array.from(typeNpms).filter((npm) => roleHolderSet.has(npm));
  } else {
    candidateNpms = Array.from(typeNpms);
  }

  if (candidateNpms.length === 0) {
    return {
      data: [],
      total: 0,
      page,
      limit,
      totalPages: 1,
    };
  }

  const conditions: SQL[] = [inArray(members.npm, candidateNpms)];
  if (search) {
    const pattern = `%${search}%`;
    const searchMatch = or(
      ilike(members.npm, pattern),
      ilike(members.name, pattern),
      ilike(members.namaPanggilan, pattern),
    );
    if (searchMatch) conditions.push(searchMatch);
  }

  const whereClause = and(...conditions);

  const [countRows, memberRows] = await Promise.all([
    db.select({ total: sql<number>`count(*)::int` }).from(members).where(whereClause),
    db
      .select({
        npm: members.npm,
        name: members.name,
        namaPanggilan: members.namaPanggilan,
        major: programs.name,
      })
      .from(members)
      .leftJoin(programs, eq(members.programId, programs.id))
      .where(whereClause)
      .orderBy(asc(members.name), asc(members.npm))
      .limit(limit)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  if (memberRows.length === 0) {
    return {
      data: [],
      total,
      page,
      limit,
      totalPages,
    };
  }

  const pageNpms = memberRows.map((row) => row.npm);
  const [assignedRoleRows, directPermRows] = await Promise.all([
    db
      .select({
        memberNpm: memberRoles.memberNpm,
        id: roles.id,
        slug: roles.slug,
        name: roles.name,
      })
      .from(memberRoles)
      .innerJoin(roles, eq(memberRoles.roleId, roles.id))
      .where(inArray(memberRoles.memberNpm, pageNpms))
      .orderBy(asc(roles.name), asc(roles.id)),
    db
      .select({
        memberNpm: memberPermissions.memberNpm,
        permission: memberPermissions.permission,
      })
      .from(memberPermissions)
      .where(inArray(memberPermissions.memberNpm, pageNpms)),
  ]);

  const uniqueRoleIds = Array.from(new Set(assignedRoleRows.map((row) => row.id)));
  const permsByRole = await fetchRolePermissionsMap(uniqueRoleIds);

  const rolesByMember = new Map<string, AuthRoleSummary[]>();
  for (const row of assignedRoleRows) {
    const list = rolesByMember.get(row.memberNpm) ?? [];
    list.push({ id: row.id, slug: row.slug, name: row.name });
    rolesByMember.set(row.memberNpm, list);
  }

  const directPermsByMember = new Map<string, Permission[]>();
  for (const row of directPermRows) {
    const list = directPermsByMember.get(row.memberNpm) ?? [];
    list.push(row.permission);
    directPermsByMember.set(row.memberNpm, list);
  }

  const data: RbacTrackedMember[] = memberRows.map((row) => {
    const isSuperAdmin = superAdminSet.has(row.npm);
    const assignedRoles = rolesByMember.get(row.npm) ?? [];
    const directPermissions = sortCanonicalPermissions(directPermsByMember.get(row.npm) ?? []);
    const rolePermissions = assignedRoles.flatMap((role) => permsByRole.get(role.id) ?? []);
    const effectivePermissionCount = computeEffectivePermissions(
      isSuperAdmin,
      rolePermissions,
      directPermissions,
    ).length;

    return {
      npm: row.npm,
      name: row.name,
      nama_panggilan: row.namaPanggilan,
      major: row.major ?? '',
      isSuperAdmin,
      roles: assignedRoles,
      directPermissions,
      effectivePermissionCount,
    };
  });

  return {
    data,
    total,
    page,
    limit,
    totalPages,
  };
}
