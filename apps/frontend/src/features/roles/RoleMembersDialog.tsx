import { useEffect, useMemo, useState } from 'react';
import { Shield, Users } from 'lucide-react';
import type { RoleDetail, RoleSummary } from '@zenith/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { rolesApi } from '@/features/roles/api';

export interface RoleMembersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: RoleSummary | null;
  reloadKey?: number;
  canAssignAccess: boolean;
  onManageAccess: (member: { npm: string; name: string }) => void;
  onViewInDirectory?: (roleId: string) => void;
}

/**
 * Modal inspecting all members currently assigned to a specific RBAC role.
 */
export function RoleMembersDialog({
  open,
  onOpenChange,
  role,
  reloadKey = 0,
  canAssignAccess,
  onManageAccess,
  onViewInDirectory,
}: RoleMembersDialogProps) {
  const roleId = role?.id ?? null;

  const [detail, setDetail] = useState<RoleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localReloadTick, setLocalReloadTick] = useState(0);
  const [fetchedKey, setFetchedKey] = useState('');
  const [searchState, setSearchState] = useState<{ roleId: string | null; query: string }>({
    roleId: null,
    query: '',
  });

  const search = searchState.roleId === roleId ? searchState.query : '';
  const setSearch = (query: string) => {
    setSearchState({ roleId, query });
  };

  const requestKey = open && roleId ? `${roleId}:${reloadKey}:${localReloadTick}` : '';
  const loading = Boolean(requestKey) && fetchedKey !== requestKey;

  useEffect(() => {
    if (!open || !roleId) return;
    let active = true;

    rolesApi
      .get(roleId)
      .then((res) => {
        if (!active) return;
        setDetail(res.data);
        setError(null);
        setFetchedKey(requestKey);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load role members');
        setFetchedKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [open, roleId, requestKey]);

  const activeMembers = useMemo(
    () => (detail && detail.id === roleId ? detail.members : []),
    [detail, roleId],
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeMembers;
    return activeMembers.filter(
      (member) =>
        member.name.toLowerCase().includes(q) ||
        member.nama_panggilan.toLowerCase().includes(q) ||
        member.npm.toLowerCase().includes(q) ||
        (member.major ?? '').toLowerCase().includes(q),
    );
  }, [activeMembers, search]);

  const totalCount =
    detail && detail.id === roleId ? detail.members.length : (role?.memberCount ?? 0);
  const permissionCount =
    detail && detail.id === roleId ? detail.permissions.length : (role?.permissions.length ?? 0);
  const hasSearch = search.trim().length > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setSearchState({ roleId: null, query: '' });
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="flex max-h-[85dvh] flex-col gap-4 overflow-hidden sm:max-w-3xl">
        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle>{role?.name ?? 'Role members'}</DialogTitle>
            {role ? (
              <Badge variant="outline" className="font-mono text-xs">
                {role.slug}
              </Badge>
            ) : null}
          </div>
          <DialogDescription>
            {role?.description || 'Members currently assigned to this role.'}
          </DialogDescription>
          <div className="flex flex-wrap items-center gap-3 pt-1 font-mono text-xs tabular-nums text-muted-foreground">
            <span>{permissionCount} permissions</span>
            <span>{totalCount} {totalCount === 1 ? 'member' : 'members'}</span>
          </div>
        </DialogHeader>

        <div className="shrink-0">
          <SearchInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
            placeholder="Filter by name, nickname, NPM, or study program"
            aria-label="Filter role members"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-0.5 py-0.5">
          <ListState
            loading={loading}
            error={error}
            isEmpty={filteredMembers.length === 0}
            onRetry={() => setLocalReloadTick((tick) => tick + 1)}
            skeleton={<ListSkeleton rows={4} />}
            empty={
              <EmptyState
                icon={Users}
                title={hasSearch ? 'No matching members' : 'No members assigned'}
                description={
                  hasSearch
                    ? 'Try a different name, nickname, or NPM.'
                    : 'Assign this role to a member from the Members page or Member Access tab.'
                }
                action={
                  hasSearch ? (
                    <Button type="button" variant="outline" onClick={() => setSearch('')}>
                      Clear search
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
                    <TableHead className="px-3">Assigned</TableHead>
                    {canAssignAccess ? (
                      <TableHead className="px-3 text-right">Actions</TableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMembers.map((member) => (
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
                      <TableCell className="px-3 text-muted-foreground">
                        {member.assignedAt ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono tabular-nums">
                              {new Date(member.assignedAt * 1000).toLocaleDateString()}
                            </span>
                            {member.assignedBy ? (
                              <span className="text-[11px]">by {member.assignedBy.name}</span>
                            ) : null}
                          </div>
                        ) : (
                          '-'
                        )}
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
          </ListState>
        </div>

        <DialogFooter className="shrink-0 pt-1">
          {onViewInDirectory && role ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => onViewInDirectory(role.id)}
            >
              Open in Member Access
            </Button>
          ) : null}
          <Button type="button" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
