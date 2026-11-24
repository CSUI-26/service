import { useEffect, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import type { RbacAuditLog, RbacAuditTargetType } from '@zenith/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { EmptyState } from '@/components/patterns/EmptyState';
import { ListState } from '@/components/patterns/ListState';
import { ListSkeleton } from '@/components/patterns/skeletons';
import { Paginator } from '@/components/Paginator';
import { rolesApi } from '@/features/roles/api';

const PAGE_SIZE = 15;

const TARGET_TYPE_LABELS: Record<RbacAuditTargetType, string> = {
  role: 'Roles',
  member_access: 'Member Access',
};

function readString(record: Record<string, unknown> | null, key: string): string | null {
  if (!record) return null;
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readNumber(record: Record<string, unknown> | null, key: string): number | null {
  if (!record) return null;
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readStringArray(record: Record<string, unknown> | null, key: string): string[] {
  if (!record) return [];
  const value = record[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function diffLists(before: string[], after: string[]): { added: string[]; removed: string[] } {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    added: after.filter((item) => !beforeSet.has(item)),
    removed: before.filter((item) => !afterSet.has(item)),
  };
}

function formatKeyList(keys: string[], max = 2): string {
  if (keys.length <= max) return keys.join(', ');
  return `${keys.slice(0, max).join(', ')} +${keys.length - max} more`;
}

function getActionBadgeProps(action: string): {
  label: string;
  variant: 'secondary' | 'outline' | 'destructive';
} {
  if (action === 'role.created') {
    return { label: 'Role created', variant: 'secondary' };
  }
  if (action === 'role.updated') {
    return { label: 'Role updated', variant: 'outline' };
  }
  if (action === 'role.deleted') {
    return { label: 'Role deleted', variant: 'destructive' };
  }
  if (action === 'member_access.updated') {
    return { label: 'Access updated', variant: 'outline' };
  }
  if (action.includes('delete')) {
    return { label: action, variant: 'destructive' };
  }
  if (action.includes('create')) {
    return { label: action, variant: 'secondary' };
  }
  return { label: action, variant: 'outline' };
}

function formatAuditSummary(row: RbacAuditLog): string {
  const { beforeState, afterState, targetType } = row;

  if (targetType === 'role') {
    if (!beforeState && afterState) {
      const name = readString(afterState, 'name') ?? readString(afterState, 'slug') ?? row.targetId;
      const perms = readStringArray(afterState, 'permissions');
      if (perms.length === 0) {
        return `Created role "${name}" with 0 permissions`;
      }
      return `Created role "${name}" (${perms.length} permissions: ${formatKeyList(perms)})`;
    }

    if (beforeState && !afterState) {
      const name = readString(beforeState, 'name') ?? readString(beforeState, 'slug') ?? row.targetId;
      const perms = readStringArray(beforeState, 'permissions');
      const assignedCount = readNumber(beforeState, 'assignedMemberCount') ?? 0;
      const base = `Deleted role "${name}" (${perms.length} permissions)`;
      return assignedCount > 0 ? `${base}; unassigned ${assignedCount} members` : base;
    }

    if (beforeState && afterState) {
      const parts: string[] = [];
      const beforeName = readString(beforeState, 'name');
      const afterName = readString(afterState, 'name');
      if (beforeName !== afterName && afterName) {
        parts.push(`name -> "${afterName}"`);
      }

      const beforeSlug = readString(beforeState, 'slug');
      const afterSlug = readString(afterState, 'slug');
      if (beforeSlug !== afterSlug && afterSlug) {
        parts.push(`slug -> ${afterSlug}`);
      }

      const beforeDesc = beforeState.description;
      const afterDesc = afterState.description;
      if (beforeDesc !== afterDesc) {
        parts.push('description updated');
      }

      const permsDiff = diffLists(
        readStringArray(beforeState, 'permissions'),
        readStringArray(afterState, 'permissions'),
      );
      if (permsDiff.added.length > 0) {
        parts.push(`+${permsDiff.added.length} perm (${formatKeyList(permsDiff.added)})`);
      }
      if (permsDiff.removed.length > 0) {
        parts.push(`-${permsDiff.removed.length} perm (${formatKeyList(permsDiff.removed)})`);
      }

      return parts.length > 0 ? parts.join('; ') : 'No role changes';
    }
  }

  if (targetType === 'member_access' && beforeState && afterState) {
    const parts: string[] = [];
    const rolesDiff = diffLists(
      readStringArray(beforeState, 'roleIds'),
      readStringArray(afterState, 'roleIds'),
    );
    if (rolesDiff.added.length > 0) {
      parts.push(`+${rolesDiff.added.length} role (${formatKeyList(rolesDiff.added)})`);
    }
    if (rolesDiff.removed.length > 0) {
      parts.push(`-${rolesDiff.removed.length} role (${formatKeyList(rolesDiff.removed)})`);
    }

    const directDiff = diffLists(
      readStringArray(beforeState, 'directPermissions'),
      readStringArray(afterState, 'directPermissions'),
    );
    if (directDiff.added.length > 0) {
      parts.push(`+${directDiff.added.length} direct (${formatKeyList(directDiff.added)})`);
    }
    if (directDiff.removed.length > 0) {
      parts.push(`-${directDiff.removed.length} direct (${formatKeyList(directDiff.removed)})`);
    }

    if (parts.length > 0) {
      return parts.join('; ');
    }

    const effectiveDiff = diffLists(
      readStringArray(beforeState, 'effectivePermissions'),
      readStringArray(afterState, 'effectivePermissions'),
    );
    if (effectiveDiff.added.length > 0 || effectiveDiff.removed.length > 0) {
      return `+${effectiveDiff.added.length} / -${effectiveDiff.removed.length} effective permissions`;
    }

    return 'No access changes';
  }

  return row.action;
}

export function RbacAuditTab() {
  const [page, setPage] = useState(1);
  const [targetType, setTargetType] = useState<RbacAuditTargetType | ''>('');
  const [logs, setLogs] = useState<RbacAuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [fetchedKey, setFetchedKey] = useState('');

  const requestKey = `${page}:${targetType}:${reloadTick}`;
  const loading = fetchedKey !== requestKey;

  useEffect(() => {
    let active = true;

    rolesApi
      .listAuditLogs({
        page,
        limit: PAGE_SIZE,
        targetType: targetType || undefined,
      })
      .then((res) => {
        if (!active) return;
        setLogs(res.data);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        setError(null);
        setFetchedKey(requestKey);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load audit logs');
        setFetchedKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [page, targetType, requestKey]);

  const hasFilter = Boolean(targetType);
  const resetFilter = () => {
    setTargetType('');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={targetType || 'all'}
            onValueChange={(value) => {
              setTargetType(value === 'all' ? '' : (value as RbacAuditTargetType));
              setPage(1);
            }}
          >
            <SelectTrigger className="w-48" aria-label="Filter target type">
              <SelectValue placeholder="All targets">
                {targetType ? TARGET_TYPE_LABELS[targetType] : 'All targets'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All targets</SelectItem>
              <SelectItem value="role">Roles</SelectItem>
              <SelectItem value="member_access">Member Access</SelectItem>
            </SelectContent>
          </Select>

          {hasFilter ? (
            <Button type="button" variant="ghost" onClick={resetFilter}>
              <RotateCcw aria-hidden="true" />
              Reset
            </Button>
          ) : null}
        </div>

        {total > 0 ? (
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {total} {total === 1 ? 'entry' : 'entries'}
          </p>
        ) : null}
      </div>

      <ListState
        loading={loading}
        error={error}
        isEmpty={logs.length === 0}
        onRetry={() => setReloadTick((tick) => tick + 1)}
        skeleton={<ListSkeleton rows={6} />}
        empty={
          <EmptyState
            icon={History}
            title={hasFilter ? 'No matching audit logs' : 'No audit logs yet'}
            description={
              hasFilter
                ? 'Change the target filter to inspect other RBAC events.'
                : 'Role and member access changes will appear here.'
            }
            action={
              hasFilter ? (
                <Button type="button" variant="outline" onClick={resetFilter}>
                  Reset filter
                </Button>
              ) : undefined
            }
          />
        }
      >
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50 text-[11px] uppercase text-muted-foreground">
              <TableRow>
                <TableHead className="px-3">Timestamp</TableHead>
                <TableHead className="px-3">Actor</TableHead>
                <TableHead className="px-3">Action</TableHead>
                <TableHead className="px-3">Target</TableHead>
                <TableHead className="px-3">Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.map((row) => {
                const badge = getActionBadgeProps(row.action);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="px-3 font-mono text-xs tabular-nums text-muted-foreground">
                      {new Date(row.createdAt * 1000).toLocaleString()}
                    </TableCell>
                    <TableCell className="px-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">
                          {row.actor?.nama_panggilan || row.actor?.name || 'System'}
                        </span>
                        {row.actorNpm ? (
                          <code className="font-mono text-xs text-muted-foreground">
                            {row.actorNpm}
                          </code>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="px-3">
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </TableCell>
                    <TableCell className="px-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">
                          {row.targetType === 'role' ? 'Role' : 'Member Access'}
                        </span>
                        <code className="font-mono text-xs text-muted-foreground">
                          {row.targetId}
                        </code>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-md whitespace-normal px-3 text-muted-foreground">
                      {formatAuditSummary(row)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        {total > 0 ? (
          <Paginator
            page={page}
            totalPages={totalPages}
            total={total}
            onPageChange={setPage}
          />
        ) : null}
      </ListState>
    </div>
  );
}
