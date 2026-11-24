import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getLoginUrl, getLogoutUrl, validateTicket, type CasUser } from '@zenith/sso-ui';
import { computeEffectivePermissions, type AuthRoleSummary, type Permission } from '@zenith/shared';
import { signToken, blockUnauthorized, requireWhitelisted, invalidateMemberAuthCache } from '../middleware/auth.js';
import {
  ADMIN_NPM_LIST,
  resolveRequestFrontendUrl,
  resolveRequestServiceUrl,
} from '../config/auth.js';
import * as repo from '../db/repository.js';
import { MemberUpdateSchema } from '../schemas/index.js';
import { createTtlCache } from '../lib/cache.js';

const DevLoginSchema = z.object({
  npm: z.string().trim().min(1).max(20),
});

function isDevAuthEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEV_AUTH === 'true';
}

interface SessionBuildResult {
  identityPayload: {
    username?: string;
    nama?: string;
    npm?: string;
    nip: string | undefined;
    kd_org: string | undefined;
    email?: string;
    org: CasUser['org'] | undefined;
  };
  sessionUser: {
    username?: string;
    nama?: string;
    npm?: string;
    nip: string | undefined;
    kd_org: string | undefined;
    email?: string;
    org: CasUser['org'] | undefined;
    isWhitelisted: boolean;
    isSuperAdmin: boolean;
    roles: AuthRoleSummary[];
    permissions: Permission[];
  };
  token: string;
}

async function buildSessionForIdentity(identity: {
  username?: string;
  nama?: string;
  npm?: string;
  nip?: string;
  kd_org?: string;
  email?: string;
  org?: CasUser['org'];
}): Promise<SessionBuildResult> {
  const npm = identity.npm;
  const snapshot = npm ? await repo.getMemberAccessSnapshot(npm) : null;
  const isWhitelisted = Boolean(snapshot?.exists);
  const isSuperAdmin = Boolean(isWhitelisted && npm && ADMIN_NPM_LIST.includes(npm));
  const roles = isWhitelisted && snapshot ? snapshot.roles : [];
  const permissions =
    isWhitelisted && snapshot
      ? computeEffectivePermissions(
          isSuperAdmin,
          snapshot.rolePermissions,
          snapshot.directPermissions,
        )
      : [];

  const identityPayload = {
    username: identity.username,
    nama: identity.nama,
    npm,
    nip: identity.nip,
    kd_org: identity.kd_org,
    email: identity.email,
    org: identity.org,
  };

  const sessionUser = {
    ...identityPayload,
    isWhitelisted,
    isSuperAdmin,
    roles,
    permissions,
  };
  const token = signToken(identityPayload);

  return { identityPayload, sessionUser, token };
}

const validatedTicketCache = createTtlCache<CasUser>(60_000);
const inFlightTickets = new Map<string, Promise<CasUser>>();

async function resolveCasTicket(ticket: string, serviceUrl: string): Promise<CasUser> {
  const cacheKey = `${serviceUrl}::${ticket}`;
  const cached = validatedTicketCache.get(cacheKey);
  if (cached) return cached;

  const existing = inFlightTickets.get(cacheKey);
  if (existing) return existing;

  const promise = validateTicket(ticket, serviceUrl)
    .then((user) => {
      validatedTicketCache.set(cacheKey, user);
      return user;
    })
    .finally(() => {
      inFlightTickets.delete(cacheKey);
    });

  inFlightTickets.set(cacheKey, promise);
  return promise;
}

function getCookieOptions(maxAge?: number) {
  return {
    httpOnly: true,
    path: '/',
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    ...(maxAge ? { maxAge } : {}),
  };
}

export async function authRoutes(fastify: FastifyInstance) {

  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    try {
      const json = body === '' ? {} : JSON.parse(body as string);
      done(null, json);
    } catch (err: any) {
      done(err, undefined);
    }
  });

  fastify.get('/api/v1/auth/login', async (req, reply) => {
    const loginUrl = getLoginUrl(resolveRequestServiceUrl(req));
    return reply.redirect(loginUrl);
  });

  fastify.get('/api/v1/auth/callback', async (req, reply) => {
    const { ticket } = req.query as { ticket?: string };
    if (!ticket) return reply.code(400).send({ error: 'Missing ticket' });
    try {
      const user = await resolveCasTicket(ticket, resolveRequestServiceUrl(req));
      const { sessionUser, token } = await buildSessionForIdentity({
        username: user.username,
        nama: user.nama,
        npm: user.npm,
        nip: user.nip,
        kd_org: user.kd_org,
        email: user.email,
        org: user.org,
      });
      reply.setCookie('token', token, getCookieOptions(7 * 24 * 3600));
      
      // Return JSON instead of redirect to avoid race condition with cookie
      if (!sessionUser.isWhitelisted) {
        return reply.code(403).send({
          error: 'NPM not registered',
          redirect: '/access-denied',
          data: { redirect: '/access-denied', user: sessionUser },
        });
      }
      return reply.send({ data: { success: true, redirect: '/', user: sessionUser } });
    } catch (err: any) {
      return reply.code(401).send({ error: err.message || 'Authentication failed' });
    }
  });

  fastify.get('/api/v1/auth/dev-accounts', async (_req, reply) => {
    if (!isDevAuthEnabled()) {
      return reply.code(404).send({ error: 'Not found' });
    }
    reply.header('Cache-Control', 'private, no-store');

    const membersList = await repo.getAllMembers({ limit: 50 });
    const accounts = await Promise.all(
      membersList.map(async (member) => {
        const snapshot = await repo.getMemberAccessSnapshot(member.npm);
        const isSuperAdmin = ADMIN_NPM_LIST.includes(member.npm);
        const effective = snapshot?.exists
          ? computeEffectivePermissions(
              isSuperAdmin,
              snapshot.rolePermissions,
              snapshot.directPermissions,
            )
          : [];
        return {
          npm: member.npm,
          name: member.name,
          email: member.email,
          major: member.major,
          isSuperAdmin,
          roles: snapshot?.roles ?? [],
          permissionCount: effective.length,
        };
      }),
    );

    return reply.send({ data: accounts });
  });

  fastify.post('/api/v1/auth/dev-login', async (req, reply) => {
    if (!isDevAuthEnabled()) {
      return reply.code(404).send({ error: 'Not found' });
    }

    const parsed = DevLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Invalid NPM' });
    }

    const { npm } = parsed.data;
    const member = await repo.getMemberByNpm(npm);
    const { sessionUser, token } = await buildSessionForIdentity({
      username: member ? member.email.split('@')[0] : `dev-${npm}`,
      nama: member ? member.name : `Unregistered (${npm})`,
      npm,
      kd_org: '01.00.12.01',
      email: member ? member.email : `${npm}@dev.local`,
    });

    reply.setCookie('token', token, getCookieOptions(7 * 24 * 3600));
    reply.setCookie('zenith_dev', '1', getCookieOptions(7 * 24 * 3600));

    if (!sessionUser.isWhitelisted) {
      return reply.code(403).send({
        error: 'NPM not registered',
        redirect: '/access-denied',
        data: { redirect: '/access-denied', user: sessionUser },
      });
    }

    return reply.send({ data: { success: true, redirect: '/', user: sessionUser } });
  });

  fastify.get('/api/v1/auth/me', { preHandler: [blockUnauthorized()] }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return reply.send({ data: req.user });
  });

  // Endpoint for user to update their own profile
  fastify.put('/api/v1/members/me', { preHandler: [blockUnauthorized(), requireWhitelisted()] }, async (req, reply) => {
    const npm = req.user?.npm;
    if (!npm) return reply.code(401).send({ error: 'Unauthorized' });

    try {
      // Lock npm at schema validation boundary
      const updates = MemberUpdateSchema.parse(req.body);
      const member = await repo.updateMember(npm, updates);
      if (!member) return reply.code(404).send({ error: 'Member not found' });
      invalidateMemberAuthCache(npm);
      return { data: member };
    } catch (err: any) {
      if (err?.code === '23505' || err?.cause?.code === '23505') {
        return reply.code(409).send({ error: 'Email already in use' });
      }
      return reply.code(400).send({ error: err.message });
    }
  });

  fastify.post('/api/v1/auth/logout', async (req, reply) => {
    const isDevSession = isDevAuthEnabled() && req.cookies?.zenith_dev === '1';
    reply.clearCookie('token', getCookieOptions());
    if (isDevSession) {
      reply.clearCookie('zenith_dev', getCookieOptions());
    }
    const frontendUrl = resolveRequestFrontendUrl(req);
    const logoutUrl = isDevSession
      ? `${frontendUrl}/login`
      : getLogoutUrl(frontendUrl);
    return reply.send({ data: { logoutUrl } });
  });
}