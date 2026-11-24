import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  computeEffectivePermissions,
  isPermissionSubset,
  PERMISSIONS,
  type MemberAccess,
  type Permission,
  type RoleSummary,
} from '@zenith/shared';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ErrorState } from '@/components/patterns/ErrorState';
import { ListSkeleton } from '@/components/patterns/skeletons';
import { useAuth } from '@/features/auth/useAuth';
import { PermissionMatrix } from '@/features/roles/PermissionMatrix';
import { rolesApi } from '@/features/roles/api';
import { cn } from '@/lib/utils';

const ROLE_RESTRICTION_TOOLTIP =
  'You cannot assign or remove a role with permissions you do not hold.';

function withTooltip(node: ReactNode, message: string | null): ReactNode {
  if (!message) return node;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex w-full">{node}</span>
      </TooltipTrigger>
      <TooltipContent>{message}</TooltipContent>
    </Tooltip>
  );
}

export interface MemberAccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member: { npm: string; name: string } | null;
  onSaved?: () => void;
}

/**
 * Dialog for assigning RBAC roles and additive direct permissions to a member.
 */
export function MemberAccessDialog({
  open,
  onOpenChange,
  member,
  onSaved,
}: MemberAccessDialogProps) {
  const { user } = useAuth();
  const memberNpm = member?.npm ?? null;

  const [access, setAccess] = useState<MemberAccess | null>(null);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [directPermissions, setDirectPermissions] = useState<Permission[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!open || !memberNpm) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      setLoadError(null);
      setSubmitError(null);
      setAccess(null);

      try {
        const [accessRes, rolesRes] = await Promise.all([
          rolesApi.getMemberAccess(memberNpm),
          rolesApi.list(),
        ]);
        if (!active) return;
        setAccess(accessRes.data);
        setRoles(rolesRes.data);
        setRoleIds(accessRes.data.roleIds);
        setDirectPermissions(accessRes.data.directPermissions);
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load member access');
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [open, memberNpm, reloadTick]);

  const isSuperAdminCaller = Boolean(user?.isSuperAdmin);
  const heldPermissions = useMemo(() => user?.permissions ?? [], [user?.permissions]);
  const allowedPermissions = isSuperAdminCaller ? PERMISSIONS : heldPermissions;
  const isLockedForCaller = Boolean(access?.isSuperAdmin && !isSuperAdminCaller);
  const controlsDisabled = saving || isLockedForCaller;

  const inheritedPermissions = useMemo(() => {
    if (roleIds.length === 0 || roles.length === 0) return [];
    const selectedRoleSet = new Set(roleIds);
    const inherited = new Set<Permission>();
    for (const role of roles) {
      if (selectedRoleSet.has(role.id)) {
        for (const perm of role.permissions) {
          inherited.add(perm);
        }
      }
    }
    return PERMISSIONS.filter((perm) => inherited.has(perm));
  }, [roleIds, roles]);

  const inheritedSet = useMemo(
    () => new Set<Permission>(inheritedPermissions),
    [inheritedPermissions],
  );

  const directSet = useMemo(
    () => new Set<Permission>(directPermissions),
    [directPermissions],
  );

  const effectivePermissions = useMemo(
    () =>
      computeEffectivePermissions(
        Boolean(access?.isSuperAdmin),
        inheritedPermissions,
        directPermissions,
      ),
    [access?.isSuperAdmin, inheritedPermissions, directPermissions],
  );

  const directOnlyCount = useMemo(
    () => directPermissions.filter((perm) => !inheritedSet.has(perm)).length,
    [directPermissions, inheritedSet],
  );

  const handleToggleRole = (role: RoleSummary, checked: boolean) => {
    if (controlsDisabled) return;
    if (!isSuperAdminCaller && !isPermissionSubset(role.permissions, heldPermissions)) {
      return;
    }
    setSubmitError(null);
    setRoleIds((prev) => {
      if (checked) {
        return prev.includes(role.id) ? prev : [...prev, role.id];
      }
      return prev.filter((id) => id !== role.id);
    });
  };

  const handleDirectPermissionsChange = (next: Permission[]) => {
    setSubmitError(null);
    setDirectPermissions(next);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!memberNpm || !access || isLockedForCaller || saving) return;

    setSaving(true);
    setSubmitError(null);
    try {
      await rolesApi.updateMemberAccess(memberNpm, {
        roleIds,
        directPermissions,
      });
      toast.success('Member access updated');
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to update member access');
    } finally {
      setSaving(false);
    }
  };

  const isBusyLoading = loading || (!access && !loadError);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="flex max-h-[85dvh] flex-col gap-4 overflow-hidden sm:max-w-3xl">
        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle>Manage member access</DialogTitle>
            {access?.isSuperAdmin ? (
              <Badge variant="secondary">
                <Lock aria-hidden="true" />
                Super Admin (.env)
              </Badge>
            ) : null}
          </div>
          <DialogDescription>
            {member ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">{member.name}</span>
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground">
                  {member.npm}
                </code>
              </span>
            ) : (
              'Assign roles and direct permission grants for this member.'
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col gap-4">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-0.5 py-0.5">
            {isBusyLoading ? (
              <ListSkeleton rows={4} />
            ) : loadError ? (
              <ErrorState
                title="Failed to load member access"
                message={loadError}
                onRetry={() => setReloadTick((tick) => tick + 1)}
              />
            ) : access ? (
              <TooltipProvider delayDuration={300}>
                {submitError ? (
                  <Alert variant="destructive">
                    <AlertCircle aria-hidden="true" />
                    <AlertTitle>Unable to save access</AlertTitle>
                    <AlertDescription>{submitError}</AlertDescription>
                  </Alert>
                ) : null}

                {access.isSuperAdmin ? (
                  <Alert>
                    <ShieldCheck aria-hidden="true" />
                    <AlertTitle>Super Admin (.env) account</AlertTitle>
                    <AlertDescription>
                      {isSuperAdminCaller
                        ? 'This member is listed in ADMIN_NPM_LIST and implicitly holds full (*) effective access. Stored role assignments and direct grants remain editable.'
                        : 'This member is listed in ADMIN_NPM_LIST and implicitly holds full (*) effective access. Only a Super Admin can modify their access.'}
                    </AlertDescription>
                  </Alert>
                ) : null}

                <section className="space-y-2.5" aria-labelledby="assigned-roles-heading">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 id="assigned-roles-heading" className="text-sm font-semibold text-foreground">
                        Assigned Roles
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Select custom roles to grant their bundled permissions.
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {roleIds.length} selected
                    </span>
                  </div>

                  {roles.length === 0 ? (
                    <div className="rounded-lg border border-border bg-muted/30 px-3 py-4 text-xs text-muted-foreground">
                      No roles defined yet. You can still assign direct permissions below.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {roles.map((role) => {
                        const checked = roleIds.includes(role.id);
                        const canToggleRole =
                          isSuperAdminCaller ||
                          isPermissionSubset(role.permissions, heldPermissions);
                        const roleDisabled = controlsDisabled || !canToggleRole;
                        const tooltip =
                          !canToggleRole && !isLockedForCaller ? ROLE_RESTRICTION_TOOLTIP : null;

                        return (
                          <div key={role.id} className="min-w-0">
                            {withTooltip(
                              <label
                                className={cn(
                                  'grid min-h-11 w-full grid-cols-[1rem_1fr] items-start gap-x-2.5 gap-y-0.5 rounded-lg border border-border bg-card px-3 py-2 transition-colors',
                                  checked && 'bg-muted/50',
                                  roleDisabled
                                    ? 'cursor-not-allowed opacity-70'
                                    : 'cursor-pointer hover:bg-muted/50',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={roleDisabled}
                                  onChange={(event) =>
                                    handleToggleRole(role, event.target.checked)
                                  }
                                  className="mt-0.5 size-4 shrink-0 rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                />
                                <span className="flex min-w-0 items-center justify-between gap-2 text-xs font-medium text-foreground">
                                  <span className="truncate">{role.name}</span>
                                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                                    {role.permissions.length}{' '}
                                    {role.permissions.length === 1 ? 'perm' : 'perms'}
                                  </span>
                                </span>
                                <code className="col-start-2 truncate font-mono text-xs text-muted-foreground">
                                  {role.slug}
                                </code>
                              </label>,
                              tooltip,
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="space-y-2.5" aria-labelledby="direct-permissions-heading">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 id="direct-permissions-heading" className="text-sm font-semibold text-foreground">
                        Direct Permission Grants
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Additive permissions granted directly to this member outside of roles.
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {directPermissions.length} direct
                    </span>
                  </div>

                  <PermissionMatrix
                    selected={directPermissions}
                    onChange={handleDirectPermissionsChange}
                    inheritedPermissions={inheritedPermissions}
                    allowedPermissions={allowedPermissions}
                    disabled={controlsDisabled}
                  />
                </section>

                <section
                  className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3.5"
                  aria-labelledby="effective-permissions-heading"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 id="effective-permissions-heading" className="text-sm font-semibold text-foreground">
                        Effective Permissions
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {access.isSuperAdmin
                          ? 'Implicitly holds all permissions from Super Admin (.env) membership.'
                          : 'Combined permissions from assigned roles and direct grants.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
                      {access.isSuperAdmin ? (
                        <Badge variant="secondary" className="font-mono">
                          All permissions (*)
                        </Badge>
                      ) : (
                        <>
                          <span className="font-semibold text-foreground">
                            {effectivePermissions.length}/{PERMISSIONS.length}
                          </span>
                          <span>
                            ({inheritedPermissions.length} from roles, {directOnlyCount} direct only)
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {access.isSuperAdmin ? null : effectivePermissions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No effective permissions assigned.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {effectivePermissions.map((perm) => {
                        const fromRole = inheritedSet.has(perm);
                        const fromDirect = directSet.has(perm);
                        const sourceLabel =
                          fromRole && fromDirect
                            ? 'role + direct'
                            : fromRole
                              ? 'role'
                              : 'direct';

                        return (
                          <Badge
                            key={perm}
                            variant={fromRole ? 'secondary' : 'outline'}
                            className="font-mono text-[11px]"
                          >
                            <span>{perm}</span>
                            <span className="text-muted-foreground">({sourceLabel})</span>
                          </Badge>
                        );
                      })}
                    </div>
                  )}
                </section>
              </TooltipProvider>
            ) : null}
          </div>

          <DialogFooter className="shrink-0 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || isBusyLoading || Boolean(loadError) || !access || isLockedForCaller}
            >
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              Save access
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
