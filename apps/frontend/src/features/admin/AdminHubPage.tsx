import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  GraduationCap,
  Images,
  Inbox,
  ShieldCheck,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AdminStats, Permission } from '@zenith/shared';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/patterns/EmptyState';
import { ListState } from '@/components/patterns/ListState';
import { PageHeader } from '@/components/patterns/PageHeader';
import { CardGridSkeleton } from '@/components/patterns/skeletons';
import { adminStatsApi } from '@/features/admin/api';
import { useAuth } from '@/features/auth/useAuth';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

interface AdminModuleLink {
  to: string;
  title: string;
  description: string;
  icon: LucideIcon;
  requiredAnyOf: readonly Permission[];
  formatMetric: (stats: AdminStats) => string | null;
}

const ADMIN_MODULES: AdminModuleLink[] = [
  {
    to: '/programs',
    title: 'Study Programs',
    description: 'Manage degree tracks, career paths, and course map links.',
    icon: GraduationCap,
    requiredAnyOf: ['programs:create', 'programs:update', 'programs:delete'],
    formatMetric: (stats) => (stats.programs !== undefined ? `${stats.programs} programs` : null),
  },
  {
    to: '/courses',
    title: 'Courses',
    description: 'Manage curriculum courses, SKS weights, and semester placement.',
    icon: BookOpen,
    requiredAnyOf: ['courses:create', 'courses:update', 'courses:delete'],
    formatMetric: (stats) => (stats.courses !== undefined ? `${stats.courses} courses` : null),
  },
  {
    to: '/members',
    title: 'Members',
    description: 'Manage cohort member records, roles, and optional birth dates.',
    icon: Users,
    requiredAnyOf: [
      'members:create',
      'members:update',
      'members:delete',
      'members:read_pii',
      'members:assign_access',
    ],
    formatMetric: (stats) => (stats.members !== undefined ? `${stats.members} members` : null),
  },
  {
    to: '/achievements',
    title: 'Achievements',
    description: 'Manage featured showcase awards and yearly achievement records.',
    icon: Trophy,
    requiredAnyOf: ['achievements:create', 'achievements:update', 'achievements:delete'],
    formatMetric: (stats) =>
      stats.achievements !== undefined ? `${stats.achievements} awards` : null,
  },
  {
    to: '/gallery',
    title: 'Gallery',
    description: 'Manage cohort photos, hero visuals, and highlight images.',
    icon: Images,
    requiredAnyOf: ['gallery:create', 'gallery:update', 'gallery:delete'],
    formatMetric: (stats) =>
      stats.galleryItems !== undefined ? `${stats.galleryItems} items` : null,
  },
  {
    to: '/activities',
    title: 'Activities',
    description: 'Manage cohort events, schedules, and activity recaps.',
    icon: Calendar,
    requiredAnyOf: ['activities:create', 'activities:update', 'activities:delete'],
    formatMetric: (stats) =>
      stats.activities !== undefined ? `${stats.activities} activities` : null,
  },
  {
    to: '/admin/requests',
    title: 'Requests & Feedback',
    description: 'Triage member content submissions, feedback, and help threads.',
    icon: Inbox,
    requiredAnyOf: [
      'content_requests:read_all',
      'content_requests:manage',
      'feedback:read_all',
      'feedback:manage',
    ],
    formatMetric: (stats) => {
      const parts: string[] = [];
      if (stats.openContentRequests !== undefined) {
        parts.push(`${stats.openContentRequests} open content`);
      }
      if (stats.openFeedbackThreads !== undefined) {
        parts.push(`${stats.openFeedbackThreads} open feedback`);
      }
      return parts.length > 0 ? parts.join(', ') : null;
    },
  },
  {
    to: '/admin/roles',
    title: 'Roles & Access',
    description: 'Build custom roles, assign permissions, and review RBAC audit logs.',
    icon: ShieldCheck,
    requiredAnyOf: ['roles:read'],
    formatMetric: () => null,
  },
];

export default function AdminHubPage() {
  useDocumentTitle('Admin Hub');

  const { hasAnyPermission } = useAuth();
  const visibleModules = ADMIN_MODULES.filter((mod) => hasAnyPermission(mod.requiredAnyOf));

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadedNonce, setLoadedNonce] = useState(-1);

  const loading = loadedNonce !== reloadNonce;

  useEffect(() => {
    let active = true;
    adminStatsApi
      .get()
      .then((res) => {
        if (!active) return;
        setStats(res.data);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load admin summary');
      })
      .finally(() => {
        if (active) setLoadedNonce(reloadNonce);
      });

    return () => {
      active = false;
    };
  }, [reloadNonce]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Hub"
        description="Central workspace for Zenith curriculum, member records, showcase media, and request triage."
      />

      <ListState
        loading={loading}
        error={error}
        isEmpty={!stats || visibleModules.length === 0}
        onRetry={() => setReloadNonce((n) => n + 1)}
        skeleton={<CardGridSkeleton count={visibleModules.length || 1} />}
        empty={
          <EmptyState
            icon={ShieldCheck}
            title={!stats ? 'Admin metrics unavailable' : 'No admin modules available'}
            description={
              !stats
                ? 'Summary counts could not be loaded right now.'
                : 'Your account does not have access to any management modules.'
            }
          />
        }
      >
        {stats ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleModules.map((mod) => {
              const Icon = mod.icon;
              const metric = mod.formatMetric(stats);
              return (
                <Link
                  key={mod.to}
                  to={mod.to}
                  className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Card className="h-full transition-colors duration-150 group-hover:border-primary/40 group-hover:bg-accent/20">
                    <CardHeader className="space-y-2 pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-muted text-foreground">
                          <Icon className="size-4" aria-hidden="true" />
                        </div>
                        {metric !== null ? (
                          <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                            {metric}
                          </Badge>
                        ) : null}
                      </div>
                      <CardTitle className="flex items-center justify-between gap-2 text-base font-bold">
                        <span>{mod.title}</span>
                        <ArrowRight
                          className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground"
                          aria-hidden="true"
                        />
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <CardDescription className="text-xs leading-relaxed">
                        {mod.description}
                      </CardDescription>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        ) : null}
      </ListState>
    </div>
  );
}
