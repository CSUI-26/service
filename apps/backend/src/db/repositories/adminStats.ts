import { inArray, sql } from 'drizzle-orm';
import type { AdminStats } from '../../schemas/index.js';
import { db } from '../client.js';
import {
  achievements,
  activities,
  contentRequests,
  courses,
  feedbackThreads,
  galleryItems,
  members,
  programs,
} from '../schema.js';

type AdminStatDomain = keyof AdminStats;

const ADMIN_STAT_QUERY_MAP: Record<AdminStatDomain, () => PromiseLike<{ total: number }[]>> = {
  programs: () => db.select({ total: sql<number>`count(*)::int` }).from(programs),
  courses: () => db.select({ total: sql<number>`count(*)::int` }).from(courses),
  members: () => db.select({ total: sql<number>`count(*)::int` }).from(members),
  achievements: () => db.select({ total: sql<number>`count(*)::int` }).from(achievements),
  galleryItems: () => db.select({ total: sql<number>`count(*)::int` }).from(galleryItems),
  activities: () => db.select({ total: sql<number>`count(*)::int` }).from(activities),
  openContentRequests: () =>
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(contentRequests)
      .where(inArray(contentRequests.status, ['open', 'in_progress'])),
  openFeedbackThreads: () =>
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(feedbackThreads)
      .where(inArray(feedbackThreads.status, ['open', 'in_progress'])),
};

const ALL_ADMIN_STAT_DOMAINS = Object.keys(ADMIN_STAT_QUERY_MAP) as AdminStatDomain[];

/**
 * Fetches admin dashboard `COUNT(*)` statistics scoped to `allowedDomains`.
 * When `allowedDomains` is omitted, all 8 domains are queried; when empty, `{}` is returned.
 */
export async function getScopedAdminStats(
  allowedDomains?: ReadonlySet<AdminStatDomain>,
): Promise<AdminStats> {
  const domainsToQuery = allowedDomains
    ? ALL_ADMIN_STAT_DOMAINS.filter((domain) => allowedDomains.has(domain))
    : ALL_ADMIN_STAT_DOMAINS;

  if (domainsToQuery.length === 0) {
    return {};
  }

  const results = await Promise.all(
    domainsToQuery.map(async (domain) => [domain, await ADMIN_STAT_QUERY_MAP[domain]()] as const),
  );

  const stats: AdminStats = {};
  for (const [domain, rows] of results) {
    stats[domain] = Number(rows[0]?.total ?? 0);
  }
  return stats;
}

/**
 * Fetches admin dashboard statistics, optionally scoped to `domains`.
 */
export async function getAdminStats(domains?: ReadonlySet<AdminStatDomain>): Promise<AdminStats> {
  return getScopedAdminStats(domains);
}
