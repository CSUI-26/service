import type { FastifyInstance } from 'fastify';
import {
  computeEffectivePermissions,
  isPermissionSubset,
  MemberAccessUpdateSchema,
  PERMISSION_CATALOG,
  RbacAuditLogQuerySchema,
  RbacMembersQuerySchema,
  RoleCreateSchema,
  RoleUpdateSchema,
} from '@zenith/shared';
import { ADMIN_NPM_LIST } from '../config/auth.js';
import * as repo from '../db/repository.js';
import {
  blockUnauthorized,
  invalidateMemberAuthCache,
  requireAnyPermission,
  requirePermission,
} from '../middleware/auth.js';

/**
 * Checks whether an error (or its Drizzle-wrapped cause) is a PostgreSQL unique violation (`23505`).
 */
function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: unknown; cause?: { code?: unknown } };
  return candidate.code === '23505' || candidate.cause?.code === '23505';
}

/**
 * Evicts cached auth snapshots for every member affected by a role mutation.
 */
function invalidateAffectedMembers(npms: readonly string[]): void {
  for (const npm of npms) {
    invalidateMemberAuthCache(npm);
  }
}

export async function roleRoutes(fastify: FastifyInstance) {
  fastify.addHook('onRequest', async (_req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
  });

  fastify.get(
    '/api/v1/permissions',
    { preHandler: [blockUnauthorized(), requireAnyPermission(['roles:read', 'members:assign_access'])] },
    async () => ({ data: PERMISSION_CATALOG }),
  );

  fastify.get(
    '/api/v1/roles',
    { preHandler: [blockUnauthorized(), requireAnyPermission(['roles:read', 'members:assign_access'])] },
    async () => ({ data: await repo.getAllRolesWithCounts() }),
  );

  fastify.get(
    '/api/v1/roles/:id',
    { preHandler: [blockUnauthorized(), requirePermission('roles:read')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const role = await repo.getRoleDetailById(id);
      if (!role) return reply.code(404).send({ error: 'Role not found' });
      return { data: role };
    },
  );

  fastify.post(
    '/api/v1/roles',
    { preHandler: [blockUnauthorized(), requirePermission('roles:create')] },
    async (req, reply) => {
      const body = RoleCreateSchema.parse(req.body);
      if (!req.user!.isSuperAdmin && !isPermissionSubset(body.permissions, req.user!.permissions)) {
        return reply.code(403).send({
          error: 'Forbidden: cannot create a role with permissions you do not hold',
        });
      }

      try {
        const role = await repo.createRole(body, req.user!.npm || '');
        return reply.code(201).send({ data: role });
      } catch (err) {
        if (isUniqueViolation(err)) {
          return reply.code(409).send({ error: 'Role slug already exists' });
        }
        throw err;
      }
    },
  );

  fastify.put(
    '/api/v1/roles/:id',
    { preHandler: [blockUnauthorized(), requirePermission('roles:update')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const body = RoleUpdateSchema.parse(req.body);

      const existing = await repo.getRoleDetailById(id);
      if (!existing) return reply.code(404).send({ error: 'Role not found' });

      if (!req.user!.isSuperAdmin) {
        if (!isPermissionSubset(existing.permissions, req.user!.permissions)) {
          return reply.code(403).send({
            error: 'Forbidden: cannot modify a role with permissions you do not hold',
          });
        }
        if (
          body.permissions !== undefined &&
          !isPermissionSubset(body.permissions, req.user!.permissions)
        ) {
          return reply.code(403).send({
            error: 'Forbidden: cannot assign permissions you do not hold',
          });
        }
      }

      try {
        const result = await repo.updateRole(id, body, req.user!.npm || '');
        if (!result) return reply.code(404).send({ error: 'Role not found' });
        invalidateAffectedMembers(result.affectedNpms);
        return { data: result.role };
      } catch (err) {
        if (isUniqueViolation(err)) {
          return reply.code(409).send({ error: 'Role slug already exists' });
        }
        throw err;
      }
    },
  );

  fastify.delete(
    '/api/v1/roles/:id',
    { preHandler: [blockUnauthorized(), requirePermission('roles:delete')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const query = req.query as { force?: string };
      const force = query.force === 'true';

      const existing = await repo.getRoleDetailById(id);
      if (!existing) return reply.code(404).send({ error: 'Role not found' });

      if (
        !req.user!.isSuperAdmin &&
        !isPermissionSubset(existing.permissions, req.user!.permissions)
      ) {
        return reply.code(403).send({
          error: 'Forbidden: cannot delete a role with permissions you do not hold',
        });
      }

      const result = await repo.deleteRole(id, { force }, req.user!.npm || '');
      if (result.status === 'not_found') {
        return reply.code(404).send({ error: 'Role not found' });
      }
      if (result.status === 'conflict') {
        return reply.code(409).send({
          error: 'Role is currently assigned to members',
          assignedMemberCount: result.assignedMemberCount,
        });
      }

      invalidateAffectedMembers(result.affectedNpms);
      return { data: { id } };
    },
  );

  fastify.get(
    '/api/v1/members/:npm/access',
    { preHandler: [blockUnauthorized(), requireAnyPermission(['members:assign_access', 'roles:read'])] },
    async (req, reply) => {
      const { npm } = req.params as { npm: string };
      const access = await repo.getMemberAccess(npm);
      if (!access) return reply.code(404).send({ error: 'Member not found' });
      return { data: access };
    },
  );

  fastify.put(
    '/api/v1/members/:npm/access',
    { preHandler: [blockUnauthorized(), requirePermission('members:assign_access')] },
    async (req, reply) => {
      const { npm } = req.params as { npm: string };
      const body = MemberAccessUpdateSchema.parse(req.body);

      if (ADMIN_NPM_LIST.includes(npm) && !req.user!.isSuperAdmin) {
        return reply.code(403).send({ error: 'Forbidden: cannot modify superadmin access' });
      }

      if (!req.user!.isSuperAdmin && npm === req.user!.npm) {
        return reply.code(403).send({ error: 'Forbidden: cannot modify your own access' });
      }

      const existingAccess = await repo.getMemberAccess(npm);
      if (!existingAccess) return reply.code(404).send({ error: 'Member not found' });

      if (
        !req.user!.isSuperAdmin &&
        !isPermissionSubset(existingAccess.effectivePermissions, req.user!.permissions)
      ) {
        return reply.code(403).send({
          error: 'Forbidden: cannot modify access for a member with permissions you do not hold',
        });
      }

      const roles = body.roleIds.length ? await repo.getRolesByIds(body.roleIds) : [];
      if (roles.length !== body.roleIds.length) {
        return reply.code(400).send({ error: 'One or more role IDs do not exist' });
      }

      if (!req.user!.isSuperAdmin) {
        const proposedPerms = computeEffectivePermissions(
          false,
          roles.flatMap((role) => role.permissions),
          body.directPermissions,
        );
        if (!isPermissionSubset(proposedPerms, req.user!.permissions)) {
          return reply.code(403).send({
            error: 'Forbidden: cannot grant permissions you do not hold',
          });
        }
      }

      const updated = await repo.updateMemberAccess(npm, body, req.user!.npm || '');
      if (!updated.exists || !updated.access) {
        return reply.code(404).send({ error: 'Member not found' });
      }

      invalidateMemberAuthCache(npm);
      return { data: updated.access };
    },
  );

  fastify.get(
    '/api/v1/rbac/audit-logs',
    { preHandler: [blockUnauthorized(), requirePermission('rbac_audit:read')] },
    async (req) => {
      const query = req.query as {
        page?: string;
        limit?: string;
        targetType?: string;
        actorNpm?: string;
      };

      const parsed = RbacAuditLogQuerySchema.parse({
        page: query.page,
        limit: query.limit,
        targetType: query.targetType === '' ? undefined : query.targetType,
        actorNpm: query.actorNpm === '' ? undefined : query.actorNpm,
      });

      return repo.getRbacAuditLogs({
        page: parsed.page ?? 1,
        limit: parsed.limit ?? 20,
        targetType: parsed.targetType,
        actorNpm: parsed.actorNpm,
      });
    },
  );

  fastify.get(
    '/api/v1/rbac/members',
    { preHandler: [blockUnauthorized(), requireAnyPermission(['roles:read', 'members:assign_access'])] },
    async (req) => {
      const query = req.query as {
        page?: string;
        limit?: string;
        search?: string;
        roleId?: string;
        accessType?: string;
      };

      const parsed = RbacMembersQuerySchema.parse({
        page: query.page,
        limit: query.limit,
        search: query.search,
        roleId: query.roleId,
        accessType: query.accessType,
      });

      return repo.getRbacTrackedMembers({
        page: parsed.page ?? 1,
        limit: parsed.limit ?? 20,
        search: parsed.search,
        roleId: parsed.roleId,
        accessType: parsed.accessType,
      });
    },
  );
}
