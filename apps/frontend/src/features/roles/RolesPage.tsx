import { useEffect, useState, type ReactNode } from 'react';
import { Pencil, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { isPermissionSubset, type RoleCreate, type RoleSummary } from '@zenith/shared';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ConfirmDialog } from '@/components/patterns/ConfirmDialog';
import { EmptyState } from '@/components/patterns/EmptyState';
import { ListState } from '@/components/patterns/ListState';
import { PageHeader } from '@/components/patterns/PageHeader';
import { ListSkeleton } from '@/components/patterns/skeletons';
import { useAuth } from '@/features/auth/useAuth';
import { MemberAccessDialog } from '@/features/roles/MemberAccessDialog';
import { MemberAccessTab } from '@/features/roles/MemberAccessTab';
import { RbacAuditTab } from '@/features/roles/RbacAuditTab';
import { RoleFormDialog } from '@/features/roles/RoleFormDialog';
import { RoleMembersDialog } from '@/features/roles/RoleMembersDialog';
import { rolesApi } from '@/features/roles/api';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { ApiError } from '@/lib/api';

const ESCALATION_TOOLTIP = 'You cannot modify or delete a role with permissions you do not hold.';

function readAssignedCount(body: unknown, fallback: number): number {
  if (body && typeof body === 'object') {
    const candidate = (body as { assignedMemberCount?: unknown }).assignedMemberCount;
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

function withRestrictedTooltip(node: ReactNode, restricted: boolean): ReactNode {
  if (!restricted) return node;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{node}</span>
      </TooltipTrigger>
      <TooltipContent>{ESCALATION_TOOLTIP}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Role Builder and RBAC Audit Log administration page (`/admin/roles`).
 */
export default function RolesPage() {
  useDocumentTitle('Roles & Access');

  const { user, hasPermission } = useAuth();
  const canCreate = hasPermission('roles:create');
  const canUpdate = hasPermission('roles:update');
  const canDelete = hasPermission('roles:delete');
  const canAssignAccess = hasPermission('members:assign_access');
  const canReadAudit = hasPermission('rbac_audit:read');
  const showActions = canUpdate || canDelete;

  const [activeTab, setActiveTab] = useState<'roles' | 'members' | 'audit'>('roles');
  const [memberRoleFilter, setMemberRoleFilter] = useState('');
  const [viewingMembersRole, setViewingMembersRole] = useState<RoleSummary | null>(null);
  const [accessTarget, setAccessTarget] = useState<{ npm: string; name: string } | null>(null);
  const [accessReloadTick, setAccessReloadTick] = useState(0);

  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== reloadTick;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RoleSummary | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<RoleSummary | null>(null);
  const [forceDelete, setForceDelete] = useState(false);
  const [assignedCount, setAssignedCount] = useState(0);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    let active = true;

    rolesApi
      .list()
      .then((res) => {
        if (!active) return;
        setRoles(res.data);
        setError(null);
        setLoadedTick(reloadTick);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load roles');
        setLoadedTick(reloadTick);
      });

    return () => {
      active = false;
    };
  }, [reloadTick]);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (role: RoleSummary) => {
    setEditing(role);
    setFormOpen(true);
  };

  const openDelete = (role: RoleSummary) => {
    setDeleting(role);
    setForceDelete(false);
    setAssignedCount(role.memberCount);
  };

  const resetDeleteState = () => {
    setDeleting(null);
    setForceDelete(false);
    setAssignedCount(0);
  };

  const handleSubmitRole = async (values: RoleCreate) => {
    setSaving(true);
    try {
      if (editing) {
        await rolesApi.update(editing.id, values);
        toast.success('Role updated');
      } else {
        await rolesApi.create(values);
        toast.success('Role created');
      }
      setFormOpen(false);
      setEditing(null);
      setReloadTick((tick) => tick + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save role');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    const target = deleting;
    setRemoving(true);
    try {
      await rolesApi.remove(target.id, forceDelete);
      toast.success('Role deleted');
      resetDeleteState();
      setReloadTick((tick) => tick + 1);
    } catch (err) {
      if (!forceDelete && err instanceof ApiError && err.status === 409) {
        setForceDelete(true);
        setAssignedCount(readAssignedCount(err.body, target.memberCount));
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Failed to delete role');
      resetDeleteState();
    } finally {
      setRemoving(false);
    }
  };

  const heldPermissions = user?.permissions ?? [];

  return (
    <TooltipProvider delayDuration={300}>
      <div className="space-y-4">
        <PageHeader
          title="Roles & Access"
          description="Build custom roles, assign permissions, and review RBAC audit logs."
          actions={
            canCreate ? (
              <Button type="button" onClick={openCreate}>
                <Plus aria-hidden="true" />
                Create role
              </Button>
            ) : null
          }
        />

        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as 'roles' | 'members' | 'audit')}
          className="space-y-4"
        >
          <TabsList>
            <TabsTrigger value="roles">Roles</TabsTrigger>
            <TabsTrigger value="members">Member Access</TabsTrigger>
            {canReadAudit ? <TabsTrigger value="audit">Audit Log</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="roles">
            <ListState
              loading={loading}
              error={error}
              isEmpty={roles.length === 0}
              onRetry={() => setReloadTick((tick) => tick + 1)}
              skeleton={<ListSkeleton rows={4} />}
              empty={
                <EmptyState
                  icon={ShieldCheck}
                  title="No roles yet"
                  description="Create the first custom role to group permissions for members."
                  action={
                    canCreate ? (
                      <Button type="button" onClick={openCreate}>
                        <Plus aria-hidden="true" />
                        Create role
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
                      <TableHead className="px-3">Role</TableHead>
                      <TableHead className="px-3">Description</TableHead>
                      <TableHead className="px-3 font-mono">Permissions</TableHead>
                      <TableHead className="px-3 font-mono">Members</TableHead>
                      {showActions ? <TableHead className="px-3 text-right">Actions</TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {roles.map((role) => {
                      const canManageRole = Boolean(
                        user?.isSuperAdmin || isPermissionSubset(role.permissions, heldPermissions),
                      );
                      const restricted = !canManageRole;

                      return (
                        <TableRow key={role.id}>
                          <TableCell className="px-3">
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-foreground">{role.name}</span>
                              <code className="font-mono text-xs text-muted-foreground">
                                {role.slug}
                              </code>
                            </div>
                          </TableCell>
                          <TableCell className="max-w-md whitespace-normal px-3 text-muted-foreground">
                            {role.description || 'No description'}
                          </TableCell>
                          <TableCell className="px-3 font-mono tabular-nums text-muted-foreground">
                            {role.permissions.length}
                          </TableCell>
                          <TableCell className="px-3">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 gap-1.5 px-2 font-mono tabular-nums text-foreground"
                              onClick={() => setViewingMembersRole(role)}
                              aria-label={`View members with ${role.name}`}
                            >
                              <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
                              <span>{role.memberCount}</span>
                            </Button>
                          </TableCell>
                          {showActions ? (
                            <TableCell className="px-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                {canUpdate
                                  ? withRestrictedTooltip(
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={restricted}
                                        onClick={() => openEdit(role)}
                                        aria-label={`Edit ${role.name}`}
                                      >
                                        <Pencil aria-hidden="true" />
                                      </Button>,
                                      restricted,
                                    )
                                  : null}
                                {canDelete
                                  ? withRestrictedTooltip(
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={restricted}
                                        onClick={() => openDelete(role)}
                                        aria-label={`Delete ${role.name}`}
                                        className="text-destructive hover:text-destructive"
                                      >
                                        <Trash2 aria-hidden="true" />
                                      </Button>,
                                      restricted,
                                    )
                                  : null}
                              </div>
                            </TableCell>
                          ) : null}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </ListState>
          </TabsContent>

          <TabsContent value="members">
            <MemberAccessTab
              roles={roles}
              roleFilter={memberRoleFilter}
              onRoleFilterChange={setMemberRoleFilter}
              reloadKey={accessReloadTick}
              canAssignAccess={canAssignAccess}
              onManageAccess={(member) => setAccessTarget(member)}
            />
          </TabsContent>

          {canReadAudit ? (
            <TabsContent value="audit">
              <RbacAuditTab />
            </TabsContent>
          ) : null}
        </Tabs>

        <RoleMembersDialog
          open={Boolean(viewingMembersRole)}
          onOpenChange={(open) => {
            if (!open) setViewingMembersRole(null);
          }}
          role={viewingMembersRole}
          reloadKey={accessReloadTick}
          canAssignAccess={canAssignAccess}
          onManageAccess={(member) => setAccessTarget(member)}
          onViewInDirectory={(roleId) => {
            setViewingMembersRole(null);
            setMemberRoleFilter(roleId);
            setActiveTab('members');
          }}
        />

        <MemberAccessDialog
          open={Boolean(accessTarget)}
          onOpenChange={(open) => {
            if (!open) setAccessTarget(null);
          }}
          member={accessTarget}
          onSaved={() => {
            setReloadTick((tick) => tick + 1);
            setAccessReloadTick((tick) => tick + 1);
          }}
        />

        <RoleFormDialog
          open={formOpen}
          onOpenChange={(open) => {
            if (!saving) {
              setFormOpen(open);
              if (!open) setEditing(null);
            }
          }}
          editing={editing}
          saving={saving}
          onSubmit={handleSubmitRole}
        />

        <ConfirmDialog
          open={Boolean(deleting)}
          onOpenChange={(open) => {
            if (!open && !removing) {
              resetDeleteState();
            }
          }}
          title={forceDelete ? 'Force delete role' : 'Delete role'}
          description={
            forceDelete ? (
              `This role is assigned to ${assignedCount} member(s). Force delete will unassign all of them.`
            ) : (
              <>
                Delete <strong>{deleting?.name}</strong>? This action cannot be undone.
              </>
            )
          }
          confirmLabel={forceDelete ? 'Force delete role' : 'Delete role'}
          pending={removing}
          onConfirm={handleConfirmDelete}
        />
      </div>
    </TooltipProvider>
  );
}
