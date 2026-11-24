import { useEffect, useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import type { z } from 'zod';
import {
  PERMISSIONS,
  RoleCreateSchema,
  type RoleCreate,
  type RoleSummary,
} from '@zenith/shared';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { FormDialog } from '@/components/patterns/FormDialog';
import { TextAreaField, TextField } from '@/components/patterns/TextField';
import { useAuth } from '@/features/auth/useAuth';
import { PermissionMatrix } from '@/features/roles/PermissionMatrix';

type RoleFormValues = z.input<typeof RoleCreateSchema>;

const emptyValues: RoleFormValues = {
  name: '',
  slug: '',
  description: '',
  permissions: [],
};

function toFormValues(role: RoleSummary | null): RoleFormValues {
  if (!role) return { ...emptyValues, permissions: [] };
  return {
    name: role.name,
    slug: role.slug,
    description: role.description,
    permissions: [...role.permissions],
  };
}

function toKebabSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface RoleFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: RoleSummary | null;
  saving: boolean;
  onSubmit: (values: RoleCreate) => Promise<void> | void;
}

export function RoleFormDialog({
  open,
  onOpenChange,
  editing,
  saving,
  onSubmit,
}: RoleFormDialogProps) {
  const { user } = useAuth();
  const slugTouchedRef = useRef(Boolean(editing));

  const form = useForm<RoleFormValues, unknown, RoleCreate>({
    resolver: zodResolver(RoleCreateSchema),
    defaultValues: toFormValues(editing),
  });

  const {
    control,
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = form;

  const permissionsValue = useWatch({ control, name: 'permissions' }) ?? [];

  useEffect(() => {
    if (open) {
      reset(toFormValues(editing));
      slugTouchedRef.current = Boolean(editing);
    }
  }, [open, editing, reset]);

  const allowedPermissions = user?.isSuperAdmin ? PERMISSIONS : (user?.permissions ?? []);
  const nameField = register('name');
  const slugField = register('slug');

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? 'Edit role' : 'Create role'}
      description={
        editing
          ? 'Update role details and assigned permissions.'
          : 'Define a custom role and choose the permissions it grants.'
      }
      onSubmit={handleSubmit(onSubmit)}
      className="sm:max-w-3xl"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {editing ? 'Save changes' : 'Create role'}
          </Button>
        </>
      }
    >
      <FieldGroup className="gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id="role-name"
            label="Role name"
            placeholder="Content Editor"
            error={errors.name?.message}
            disabled={saving}
            {...nameField}
            onChange={(event) => {
              nameField.onChange(event);
              if (!editing && !slugTouchedRef.current) {
                setValue('slug', toKebabSlug(event.target.value), {
                  shouldValidate: Boolean(errors.slug),
                  shouldDirty: true,
                });
              }
            }}
          />

          <Field data-invalid={Boolean(errors.slug)}>
            <FieldLabel htmlFor="role-slug">Slug</FieldLabel>
            <Input
              id="role-slug"
              placeholder="content-editor"
              className="font-mono"
              aria-invalid={Boolean(errors.slug)}
              aria-describedby={errors.slug ? 'role-slug-error' : 'role-slug-hint'}
              disabled={saving}
              {...slugField}
              onChange={(event) => {
                slugTouchedRef.current = true;
                slugField.onChange(event);
              }}
            />
            {errors.slug?.message ? (
              <FieldError id="role-slug-error">{errors.slug.message}</FieldError>
            ) : (
              <FieldDescription id="role-slug-hint">
                Lowercase letters, numbers, and hyphens.
              </FieldDescription>
            )}
          </Field>
        </div>

        <TextAreaField
          id="role-description"
          label="Description"
          placeholder="Optional summary of what this role manages."
          rows={2}
          hint="Optional. Max 300 characters."
          error={errors.description?.message}
          disabled={saving}
          {...register('description')}
        />

        <Field data-invalid={Boolean(errors.permissions)}>
          <FieldLabel>Permissions</FieldLabel>
          <PermissionMatrix
            selected={permissionsValue}
            onChange={(next) => {
              setValue('permissions', next, {
                shouldValidate: true,
                shouldDirty: true,
              });
            }}
            allowedPermissions={allowedPermissions}
            disabled={saving}
          />
          {errors.permissions?.message ? (
            <FieldError>{errors.permissions.message}</FieldError>
          ) : null}
        </Field>
      </FieldGroup>
    </FormDialog>
  );
}
