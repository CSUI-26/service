import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { PERMISSION_CATALOG, PERMISSIONS, type Permission } from '@zenith/shared';
import { cn } from 'cn';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export interface PermissionMatrixProps {
  selected: readonly Permission[];
  onChange: (next: Permission[]) => void;
  allowedPermissions?: readonly Permission[];
  inheritedPermissions?: readonly Permission[];
  disabled?: boolean;
}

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

interface DomainCheckboxProps {
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
  label: string;
  onChange: () => void;
}

function DomainCheckbox({
  checked,
  indeterminate,
  disabled,
  label,
  onChange,
}: DomainCheckboxProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <label
      className={cn(
        'flex min-h-10 items-center gap-2.5 rounded-md px-2 py-1.5 text-xs font-semibold text-foreground transition-colors',
        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:bg-muted/50',
      )}
    >
      <input
        ref={inputRef}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="size-4 shrink-0 rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <span>{label}</span>
    </label>
  );
}

export function PermissionMatrix({
  selected,
  onChange,
  allowedPermissions,
  inheritedPermissions,
  disabled = false,
}: PermissionMatrixProps) {
  const selectedSet = useMemo(() => new Set<Permission>(selected), [selected]);
  const allowedSet = useMemo(
    () => (allowedPermissions ? new Set<Permission>(allowedPermissions) : null),
    [allowedPermissions],
  );
  const inheritedSet = useMemo(
    () => (inheritedPermissions ? new Set<Permission>(inheritedPermissions) : null),
    [inheritedPermissions],
  );

  const handleToggleDomain = (
    toggleablePerms: readonly Permission[],
    allToggleableSelected: boolean,
  ) => {
    if (disabled || toggleablePerms.length === 0) return;

    const next = new Set(selectedSet);
    if (allToggleableSelected) {
      for (const perm of toggleablePerms) {
        next.delete(perm);
      }
    } else {
      for (const perm of toggleablePerms) {
        next.add(perm);
      }
    }
    onChange(PERMISSIONS.filter((perm) => next.has(perm)));
  };

  const handleTogglePermission = (perm: Permission, nextChecked: boolean) => {
    if (disabled) return;
    if (allowedSet && !allowedSet.has(perm)) return;
    if (inheritedSet?.has(perm)) return;

    const next = new Set(selectedSet);
    if (nextChecked) {
      next.add(perm);
    } else {
      next.delete(perm);
    }
    onChange(PERMISSIONS.filter((item) => next.has(item)));
  };

  return (
    <TooltipProvider delayDuration={300}>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <Table className="text-xs">
          <TableHeader className="bg-muted/50 text-[11px] uppercase text-muted-foreground">
            <TableRow>
              <TableHead className="w-52 px-3">Domain</TableHead>
              <TableHead className="px-3">Permissions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {PERMISSION_CATALOG.map((group) => {
              const domainPerms = group.permissions.map((entry) => entry.key);
              const allowedInDomain = domainPerms.filter((perm) =>
                allowedSet ? allowedSet.has(perm) : true,
              );
              const toggleablePerms = allowedInDomain.filter(
                (perm) => !(inheritedSet?.has(perm) ?? false),
              );

              const activeCount = domainPerms.filter(
                (perm) => selectedSet.has(perm) || Boolean(inheritedSet?.has(perm)),
              ).length;
              const someSelected = activeCount > 0;
              const allSelected = activeCount === domainPerms.length;
              const allToggleableSelected =
                toggleablePerms.length > 0 &&
                toggleablePerms.every((perm) => selectedSet.has(perm));
              const domainChecked =
                toggleablePerms.length > 0 ? allToggleableSelected : allSelected;
              const domainIndeterminate = someSelected && !allSelected;
              const domainDisabled = disabled || toggleablePerms.length === 0;

              const domainTooltip =
                allowedSet && allowedInDomain.length === 0
                  ? 'You can only grant permissions you hold.'
                  : toggleablePerms.length === 0 && activeCount > 0
                    ? 'Granted by an assigned role'
                    : null;

              return (
                <TableRow key={group.domain} className="hover:bg-transparent">
                  <TableCell className="w-52 px-3 py-2 align-top">
                    <div className="flex items-center justify-between gap-2">
                      {withTooltip(
                        <DomainCheckbox
                          checked={domainChecked}
                          indeterminate={domainIndeterminate}
                          disabled={domainDisabled}
                          label={group.label}
                          onChange={() =>
                            handleToggleDomain(toggleablePerms, allToggleableSelected)
                          }
                        />,
                        domainTooltip,
                      )}
                      <span
                        aria-hidden="true"
                        className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground"
                      >
                        {activeCount}/{domainPerms.length}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="px-3 py-2 whitespace-normal align-top">
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {group.permissions.map((entry) => {
                        const isDirect = selectedSet.has(entry.key);
                        const isInherited = Boolean(inheritedSet?.has(entry.key));
                        const isAllowed = allowedSet ? allowedSet.has(entry.key) : true;
                        const isChecked = isDirect || isInherited;
                        const isItemDisabled = disabled || !isAllowed || isInherited;

                        const itemTooltip = !isAllowed
                          ? 'You can only grant permissions you hold.'
                          : isInherited
                            ? 'Granted by an assigned role'
                            : null;

                        return (
                          <div key={entry.key} className="min-w-0">
                            {withTooltip(
                              <label
                                className={cn(
                                  'grid min-h-10 w-full grid-cols-[1rem_1fr] items-start gap-x-2.5 gap-y-0.5 rounded-md border border-transparent px-2.5 py-2 transition-colors',
                                  isChecked && 'border-border bg-muted/50',
                                  isItemDisabled
                                    ? 'cursor-not-allowed opacity-70'
                                    : 'cursor-pointer hover:bg-muted/50',
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={isItemDisabled}
                                  onChange={(event) =>
                                    handleTogglePermission(entry.key, event.target.checked)
                                  }
                                  className="mt-0.5 size-4 shrink-0 rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                />
                                <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-medium text-foreground">
                                  {entry.label}
                                  {isInherited ? (
                                    <Badge variant="secondary">From role</Badge>
                                  ) : null}
                                </span>
                                <code className="col-start-2 truncate font-mono text-xs text-muted-foreground">
                                  {entry.key}
                                </code>
                              </label>,
                              itemTooltip,
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </TooltipProvider>
  );
}
