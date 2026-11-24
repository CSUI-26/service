import { FastifyRequest, FastifyReply } from 'fastify';
import jwt from 'jsonwebtoken';
import {
  computeEffectivePermissions,
  type AuthRoleSummary,
  type Member,
  type Permission,
} from '@zenith/shared';
import { JWT_SECRET, ADMIN_NPM_LIST, isVercelRuntime } from '../config/auth.js';
import * as repo from '../db/repository.js';
import { createTtlCache } from '../lib/cache.js';

const memberAuthCache = createTtlCache<AuthUser>(30_000);

/**
 * Invalidates cached auth snapshots for one member NPM or all cached members.
 */
export function invalidateMemberAuthCache(npm?: string): void {
  if (npm) memberAuthCache.delete(npm);
  else memberAuthCache.clear();
}

export interface AuthUser {
  nama: string;
  npm?: string;
  nip?: string;
  kd_org?: string;
  email?: string;
  isWhitelisted: boolean; // true jika NPM ada di DB members
  isSuperAdmin: boolean;
  roles: AuthRoleSummary[];
  permissions: Permission[];
  /** @deprecated Temporary compatibility flag; removed once all routes migrate to permissions (Task 15). */
  isAdmin: boolean;
  org?: { faculty: string; studyProgram: string; programType: string };
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

function extractToken(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7);
  const cookies = (req as any).cookies;
  if (cookies && cookies.token) return cookies.token;
  return null;
}

async function toUser(payload: any, useCache = false): Promise<AuthUser> {
  const npm = typeof payload?.npm === 'string' && payload.npm.length > 0 ? payload.npm : undefined;
  if (useCache && npm) {
    const cached = memberAuthCache.get(npm);
    if (cached) return cached;
  }

  const snapshot = npm
    ? await repo.getMemberAccessSnapshot(npm)
    : { exists: false, roles: [], rolePermissions: [], directPermissions: [] };
  const isWhitelisted = snapshot.exists;
  // Unwhitelisted env NPMs must never bypass DB member registration.
  const isSuperAdmin = Boolean(isWhitelisted && npm && ADMIN_NPM_LIST.includes(npm));
  const roles = isWhitelisted ? snapshot.roles : [];
  const permissions = isWhitelisted
    ? computeEffectivePermissions(isSuperAdmin, snapshot.rolePermissions, snapshot.directPermissions)
    : [];
  const isAdmin = isWhitelisted && (isSuperAdmin || permissions.length > 0);

  const result: AuthUser = {
    nama: typeof payload?.nama === 'string' ? payload.nama : '',
    npm,
    nip: payload?.nip,
    email: payload?.email,
    kd_org: payload?.kd_org,
    ...(payload?.org ? { org: payload.org } : {}),
    isWhitelisted,
    isSuperAdmin,
    roles,
    permissions,
    isAdmin,
  };

  if (useCache && npm) {
    memberAuthCache.set(npm, result);
  }

  return result;
}

async function attachUserFromToken(req: FastifyRequest, token: string, useCache = false): Promise<void> {
  const payload = jwt.verify(token, JWT_SECRET) as any;
  req.user = await toUser(payload, useCache);
}

/**
 * Checks whether an authenticated, whitelisted user holds the given permission.
 */
export function hasPermission(user: AuthUser | undefined, permission: Permission): boolean {
  return Boolean(user?.isWhitelisted && (user.isSuperAdmin || user.permissions?.includes(permission)));
}

/**
 * Checks whether an authenticated, whitelisted user holds at least one of the given permissions.
 */
export function hasAnyPermission(user: AuthUser | undefined, permissions: readonly Permission[]): boolean {
  return Boolean(
    user?.isWhitelisted && (user.isSuperAdmin || permissions.some((p) => user.permissions?.includes(p))),
  );
}

export function blockUnauthorized() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const token = extractToken(req);
    if (!token) return reply.code(401).send({ error: 'Unauthorized' });
    try {
      await attachUserFromToken(req, token, false);
    } catch {
      return reply.code(401).send({ error: 'Invalid token' });
    }
  };
}

export function optionalAuth() {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const token = extractToken(req);
    if (!token) return;
    try {
      await attachUserFromToken(req, token, !isVercelRuntime());
    } catch {
      // Ignore invalid or expired tokens so public reads fall back to unauthenticated view
    }
  };
}

/**
 * Strips private member fields (`email`, `role`, `dateOfBirth`) based on caller access level.
 */
export function serializeMemberForViewer(
  member: Member,
  user?: AuthUser,
): Omit<Member, 'email' | 'role' | 'dateOfBirth'> | Omit<Member, 'dateOfBirth'> | Member {
  if (!user?.isWhitelisted) {
    const { email: _email, role: _role, dateOfBirth: _dob, ...publicMember } = member;
    return publicMember;
  }
  if (user.npm !== member.npm && !hasPermission(user, 'members:read_pii')) {
    const { dateOfBirth: _dob, ...peerMember } = member;
    return peerMember;
  }
  return member;
}

function requireAccess(
  check: (user: AuthUser) => boolean,
  forbiddenMessage = 'Forbidden: missing required permission',
) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user?.isWhitelisted) {
      return reply.code(403).send({ error: 'Forbidden: NPM not registered as member' });
    }
    if (!check(req.user)) {
      return reply.code(403).send({ error: forbiddenMessage });
    }
  };
}

/**
 * Temporary legacy admin guard; removed in Task 15 once all routes migrate to permissions.
 */
export function adminOnly() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user?.isAdmin) {
      return reply.code(403).send({ error: 'Forbidden: admin only' });
    }
  };
}

export function requireWhitelisted() {
  return requireAccess(() => true);
}

/**
 * Enforces member whitelist membership and a single required permission.
 */
export function requirePermission(permission: Permission) {
  return requireAccess((user) => hasPermission(user, permission));
}

/**
 * Enforces member whitelist membership and at least one of the given permissions.
 */
export function requireAnyPermission(permissions: readonly Permission[]) {
  return requireAccess((user) => hasAnyPermission(user, permissions));
}

export function signToken(payload: any): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}