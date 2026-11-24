import type { FastifyInstance } from 'fastify';
import { PERMISSIONS, type AdminStats, type Permission } from '@zenith/shared';
import { blockUnauthorized, hasAnyPermission, requireAnyPermission } from '../middleware/auth.js';
import * as repo from '../db/repository.js';

const ADMIN_STATS_DOMAIN_PERMISSIONS: ReadonlyArray<
  readonly [domain: keyof AdminStats, permissions: readonly Permission[]]
> = [
  ['programs', ['programs:create', 'programs:update', 'programs:delete']],
  ['courses', ['courses:create', 'courses:update', 'courses:delete']],
  ['members', ['members:create', 'members:update', 'members:delete', 'members:read_pii', 'members:assign_access']],
  ['achievements', ['achievements:create', 'achievements:update', 'achievements:delete']],
  ['galleryItems', ['gallery:create', 'gallery:update', 'gallery:delete']],
  ['activities', ['activities:create', 'activities:update', 'activities:delete']],
  ['openContentRequests', ['content_requests:read_all', 'content_requests:manage']],
  ['openFeedbackThreads', ['feedback:read_all', 'feedback:manage']],
];

export async function adminStatsRoutes(fastify: FastifyInstance) {
  fastify.get(
    '/api/v1/admin/stats',
    { preHandler: [blockUnauthorized(), requireAnyPermission(PERMISSIONS)] },
    async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const allowedDomains = new Set<keyof AdminStats>();
      for (const [domain, permissions] of ADMIN_STATS_DOMAIN_PERMISSIONS) {
        if (hasAnyPermission(req.user, permissions)) {
          allowedDomains.add(domain);
        }
      }
      const stats = await repo.getScopedAdminStats(allowedDomains);
      return { data: stats };
    },
  );
}
