import { useEffect, useState } from 'react';
import { RotateCcw, Shield, Users } from 'lucide-react';
import {
  PERMISSIONS,
  type RbacMemberAccessFilterType,
  type RbacTrackedMember,
  type RoleSummary,
} from '@zenith/shared';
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
import { SearchInput } from '@/components/patterns/SearchInput';
import { ListSkeleton } from '@/components/patterns/skeletons';
import { Paginator } from '@/components/Paginator';
import { rolesApi } from '@/features/roles/api';

const PAGE_SIZE = 15;

const ACCESS_TYPE_LABELS: Record<RbacMemberAccessFilterType, string> = {
  all: 'All elevated',
  superadmin: 'Super Admins',
  role: 'With roles',
  direct: 'Direct permissions',
};

export interface MemberAccessTabProps {
  roles: RoleSummary[];
  roleFilter: string;
  onRoleFilterChange: (roleId: string) => void;
  reloadKey?: number;
  canAssignAccess: boolean;
  onManageAccess: (member: { npm: string; name: string }) => void;
}

/**
 * Filterable, paginated directory of members holding roles, direct permissions, or Super Admin access.
 */
export function MemberAccessTab({
  roles,
  roleFilter,
  onRoleFilterChange,
  reloadKey = 0,
  canAssignAccess,
  onManageAccess,
}: MemberAccessTabProps) {
  const [search, setSearch] = useState('');
  const [accessType, setAccessType] = useState<RbacMemberAccessFilterType>('all');
  const filterKey = `${search}:${roleFilter}:${accessType}`;
  const [pageState, setPageState] = useState<{ key: string; page: number }>({
    key: filterKey,
    page: 1,
  });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (nextPage: number) => {
    setPageState({ key: filterKey, page: nextPage });
  };

  const [members, setMembers] = useState<RbacTrackedMember[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState(0);
  const [fetchedKey, setFetchedKey] = useState('');

  const trimmedSearch = search.trim();
  const requestKey = `${page}:${trimmedSearch}:${roleFilter}:${accessType}:${reloadKey}:${localReloadTick}`;
  const loading = fetchedKey !== requestKey;

  useEffect(() => {
    let active = true;

    rolesApi
      .listTrackedMembers({
        page,
        limit: PAGE_SIZE,
        search: trimmedSearch || undefined,
        roleId: roleFilter || undefined,
        accessType,
      })
      .then((res) => {
        if (!active) return;
        setMembers(res.data);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        setError(null);
        setFetchedKey(requestKey);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load member access directory');
        setFetchedKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [page, trimmedSearch, roleFilter, accessType, requestKey]);

  const selectedRoleName = roles.find((role) => role.id === roleFilter)?.name ?? 'All roles';
  const hasFilter = Boolean(trimmedSearch || roleFilter || accessType !== 'all');

  const resetFilters = () => {
    setSearch('');
    onRoleFilterChange('');
    setAccessType('all');
    setPageState({ key: '::all', page: 1 });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <SearchInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
            placeholder="Search name, nickname, or NPM"
            aria-label="Search elevated members"
            className="w-full sm:max-w-xs"
          />

          <Select
            value={roleFilter || 'all'}
            onValueChange={(value) => {
              onRoleFilterChange(value === 'all' ? '' : value);
            }}
          >
            <SelectTrigger className="w-48" aria-label="Filter by role">
              <SelectValue placeholder="All roles">{selectedRoleName}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              {roles.map((role) => (
                <SelectItem key={role.id} value={role.id}>
                  {role.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={accessType}
            onValueChange={(value) => setAccessType(value as RbacMemberAccessFilterType)}
          >
            <SelectTrigger className="w-44" aria-label="Filter by access type">
              <SelectValue placeholder="All elevated">
                {ACCESS_TYPE_LABELS[accessType]}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All elevated</SelectItem>
              <SelectItem value="superadmin">Super Admins</SelectItem>
              <SelectItem value="role">With roles</SelectItem>
              <SelectItem value="direct">Direct permissions</SelectItem>
            </SelectContent>
          </Select>

          {hasFilter ? (
            <Button type="button" variant="ghost" onClick={resetFilters}>
              <RotateCcw aria-hidden="true" />
              Reset
            </Button>
          ) : null}
        </div>

        {total > 0 ? (
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {total} {total === 1 ? 'member' : 'members'}
          </p>
        ) : null}
      </div>

      <ListState
        loading={loading}
        error={error}
        isEmpty={members.length === 0}
        onRetry={() => setLocalReloadTick((tick) => tick + 1)}
        skeleton={<ListSkeleton rows={6} />}
        empty={
          <EmptyState
            icon={Users}
            title={hasFilter ? 'No matching members' : 'No members with elevated access'}
            description={
              hasFilter
                ? 'Change the search keyword or role filter to view other members.'
                : 'Members assigned a role, direct permissions, or Super Admin status will appear here.'
            }
            action={
              hasFilter ? (
                <Button type="button" variant="outline" onClick={resetFilters}>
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
                <TableHead className="px-3 font-mono">NPM</TableHead>
                <TableHead className="px-3">Member</TableHead>
                <TableHead className="px-3">Study Program</TableHead>
                <TableHead className="px-3">Roles</TableHead>
                <TableHead className="px-3 font-mono">Direct</TableHead>
                <TableHead className="px-3 font-mono">Effective</TableHead>
                {canAssignAccess ? (
                  <TableHead className="px-3 text-right">Actions</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => (
                <TableRow key={member.npm}>
                  <TableCell className="px-3 font-mono tabular-nums text-primary">
                    {member.npm}
                  </TableCell>
                  <TableCell className="px-3">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-foreground">{member.name}</span>
                        {member.isSuperAdmin ? (
                          <Badge variant="secondary" className="text-[10px]">
                            Super Admin
                          </Badge>
                        ) : null}
                      </div>
                      <span className="text-muted-foreground">{member.nama_panggilan}</span>
                    </div>
                  </TableCell>
                  <TableCell className="px-3 text-muted-foreground">
                    {member.major || '-'}
                  </TableCell>
                  <TableCell className="px-3">
                    {member.roles.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {member.roles.map((role) => (
                          <Badge key={role.id} variant="outline">
                            {role.name}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="px-3 font-mono tabular-nums text-muted-foreground">
                    {member.directPermissions.length > 0 ? (
                      <Badge variant="outline" className="font-mono">
                        +{member.directPermissions.length}
                      </Badge>
                    ) : (
                      '0'
                    )}
                  </TableCell>
                  <TableCell className="px-3 font-mono tabular-nums text-muted-foreground">
                    {member.effectivePermissionCount} / {PERMISSIONS.length}
                  </TableCell>
                  {canAssignAccess ? (
                    <TableCell className="px-3 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() =>
                          onManageAccess({ npm: member.npm, name: member.name })
                        }
                        aria-label={`Manage access for ${member.name}`}
                        title="Manage access"
                      >
                        <Shield aria-hidden="true" />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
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
