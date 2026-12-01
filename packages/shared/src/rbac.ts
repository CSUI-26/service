import { z } from 'zod';

/**
 * Canonical `resource:action` permission keys from PRD §4.
 */
export const PERMISSIONS = [
  'programs:create',
  'programs:update',
  'programs:delete',
  'courses:create',
  'courses:update',
  'courses:delete',
  'members:create',
  'members:update',
  'members:delete',
  'members:read_pii',
  'members:assign_access',
  'achievements:create',
  'achievements:update',
  'achievements:delete',
  'gallery:create',
  'gallery:update',
  'gallery:delete',
  'activities:create',
  'activities:update',
  'activities:delete',
  'content_requests:read_all',
  'content_requests:manage',
  'feedback:read_all',
  'feedback:manage',
  'roles:read',
  'roles:create',
  'roles:update',
  'roles:delete',
  'rbac_audit:read',
] as const;

export const PermissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof PermissionSchema>;

export interface PermissionCatalogEntry {
  readonly key: Permission;
  readonly label: string;
  readonly description: string;
}

export interface PermissionCatalogDomain {
  readonly domain: string;
  readonly label: string;
  readonly permissions: readonly PermissionCatalogEntry[];
}

export const PERMISSION_CATALOG: readonly PermissionCatalogDomain[] = [
  {
    domain: 'programs',
    label: 'Programs',
    permissions: [
      {
        key: 'programs:create',
        label: 'Create Programs',
        description: 'Create new study programs',
      },
      {
        key: 'programs:update',
        label: 'Update Programs',
        description: 'Edit study program details and career tracks',
      },
      {
        key: 'programs:delete',
        label: 'Delete Programs',
        description: 'Delete study programs',
      },
    ],
  },
  {
    domain: 'courses',
    label: 'Courses',
    permissions: [
      {
        key: 'courses:create',
        label: 'Create Courses',
        description: 'Add courses to study program semesters',
      },
      {
        key: 'courses:update',
        label: 'Update Courses',
        description: 'Edit or relocate courses across semesters and programs',
      },
      {
        key: 'courses:delete',
        label: 'Delete Courses',
        description: 'Remove courses from study programs',
      },
    ],
  },
  {
    domain: 'members',
    label: 'Members',
    permissions: [
      {
        key: 'members:create',
        label: 'Create Members',
        description: 'Add new whitelisted members',
      },
      {
        key: 'members:update',
        label: 'Update Members',
        description: 'Edit member profiles and upload peer avatars',
      },
      {
        key: 'members:delete',
        label: 'Delete Members',
        description: 'Remove non-superadmin members',
      },
      {
        key: 'members:read_pii',
        label: 'Read Member PII',
        description: 'View peer date of birth fields',
      },
      {
        key: 'members:assign_access',
        label: 'Assign Member Access',
        description: 'Read and update member roles and direct permission grants',
      },
    ],
  },
  {
    domain: 'achievements',
    label: 'Achievements',
    permissions: [
      {
        key: 'achievements:create',
        label: 'Create Achievements',
        description: 'Create achievements and upload achievement banners',
      },
      {
        key: 'achievements:update',
        label: 'Update Achievements',
        description: 'Edit achievements and upload achievement banners',
      },
      {
        key: 'achievements:delete',
        label: 'Delete Achievements',
        description: 'Delete achievements',
      },
    ],
  },
  {
    domain: 'gallery',
    label: 'Gallery',
    permissions: [
      {
        key: 'gallery:create',
        label: 'Create Gallery Items',
        description: 'Create gallery items and upload gallery images',
      },
      {
        key: 'gallery:update',
        label: 'Update Gallery Items',
        description: 'Edit gallery items and upload gallery images',
      },
      {
        key: 'gallery:delete',
        label: 'Delete Gallery Items',
        description: 'Delete gallery items',
      },
    ],
  },
  {
    domain: 'activities',
    label: 'Activities',
    permissions: [
      {
        key: 'activities:create',
        label: 'Create Activities',
        description: 'Create activities and upload activity images',
      },
      {
        key: 'activities:update',
        label: 'Update Activities',
        description: 'Edit activities and upload activity images',
      },
      {
        key: 'activities:delete',
        label: 'Delete Activities',
        description: 'Delete activities',
      },
    ],
  },
  {
    domain: 'content_requests',
    label: 'Content Requests',
    permissions: [
      {
        key: 'content_requests:read_all',
        label: 'Read All Content Requests',
        description: 'View content request threads submitted by all members',
      },
      {
        key: 'content_requests:manage',
        label: 'Manage Content Requests',
        description: 'Triage status, moderate any request or reply, and post with staff badge',
      },
    ],
  },
  {
    domain: 'feedback',
    label: 'Feedback & Help',
    permissions: [
      {
        key: 'feedback:read_all',
        label: 'Read All Feedback',
        description: 'View feedback and help threads submitted by all members',
      },
      {
        key: 'feedback:manage',
        label: 'Manage Feedback',
        description: 'Triage status, moderate any thread or reply, and post with staff badge',
      },
    ],
  },
  {
    domain: 'roles',
    label: 'Roles',
    permissions: [
      {
        key: 'roles:read',
        label: 'Read Roles',
        description: 'View role definitions and permission catalog',
      },
      {
        key: 'roles:create',
        label: 'Create Roles',
        description: 'Create custom roles in the Role Builder',
      },
      {
        key: 'roles:update',
        label: 'Update Roles',
        description: 'Update existing roles and their assigned permissions',
      },
      {
        key: 'roles:delete',
        label: 'Delete Roles',
        description: 'Delete roles including force-unassignment',
      },
    ],
  },
  {
    domain: 'rbac_audit',
    label: 'RBAC Audit',
    permissions: [
      {
        key: 'rbac_audit:read',
        label: 'Read RBAC Audit Logs',
        description: 'View audit logs for role and member access changes',
      },
    ],
  },
] as const;

const GOVERNANCE_PERMISSION_SET = new Set<Permission>([
  'members:assign_access',
  'roles:read',
  'roles:create',
  'roles:update',
  'roles:delete',
  'rbac_audit:read',
]);

/**
 * All 23 operational permissions included in the seeded "Admin" preset role
 * (excludes the 6 governance permissions).
 */
export const ADMIN_PRESET_PERMISSIONS: readonly Permission[] = PERMISSIONS.filter(
  (permission) => !GOVERNANCE_PERMISSION_SET.has(permission),
);

const uniqueStringList = (schema: z.ZodType<string>) =>
  z.array(schema).transform((items) => Array.from(new Set(items)));

const uniquePermissionsSchema = z
  .array(PermissionSchema)
  .transform((items): Permission[] => Array.from(new Set(items)));

// Auth user & role summary schemas
export const AuthRoleSummarySchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
});

export const AuthUserSchema = z.object({
  nama: z.string(),
  npm: z.string().optional(),
  nip: z.string().optional(),
  email: z.string().optional(),
  kd_org: z.string().optional(),
  org: z
    .object({
      faculty: z.string(),
      studyProgram: z.string(),
      programType: z.string(),
    })
    .optional(),
  isWhitelisted: z.boolean(),
  isSuperAdmin: z.boolean(),
  roles: z.array(AuthRoleSummarySchema),
  permissions: z.array(PermissionSchema),
});

// Role Builder schemas
export const RoleSummarySchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  permissions: z.array(PermissionSchema),
  memberCount: z.number().int().min(0),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

export const RoleAssignedMemberSchema = z.object({
  npm: z.string(),
  name: z.string(),
  nama_panggilan: z.string(),
  major: z.string().optional(),
  isSuperAdmin: z.boolean().optional(),
  assignedAt: z.number().int().optional(),
  assignedBy: z
    .object({
      npm: z.string(),
      name: z.string(),
    })
    .nullable()
    .optional(),
});

export const RoleDetailSchema = RoleSummarySchema.extend({
  members: z.array(RoleAssignedMemberSchema),
});

const RoleEditableFields = {
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and single hyphens'),
  name: z
    .string()
    .trim()
    .min(1, 'Role name is required')
    .max(80, 'Role name must be at most 80 characters'),
  description: z
    .string()
    .trim()
    .max(300, 'Description must be at most 300 characters'),
  permissions: uniquePermissionsSchema,
};

export const RoleCreateSchema = z.object({
  ...RoleEditableFields,
  description: RoleEditableFields.description.default(''),
});

export const RoleUpdateSchema = z.object(RoleEditableFields).partial();

// Member access assignment schemas
export const MemberAccessSchema = z.object({
  npm: z.string().min(1),
  isSuperAdmin: z.boolean(),
  roleIds: z.array(z.string().min(1)),
  directPermissions: z.array(PermissionSchema),
  effectivePermissions: z.array(PermissionSchema),
});

export const MemberAccessUpdateSchema = z.object({
  roleIds: uniqueStringList(z.string().trim().min(1)),
  directPermissions: uniquePermissionsSchema,
});

// RBAC audit log schemas
export const RbacAuditTargetTypeSchema = z.enum(['role', 'member_access']);

export const RbacAuditLogSchema = z.object({
  id: z.number().int().positive(),
  actorNpm: z.string().nullable(),
  actor: RoleAssignedMemberSchema.optional(),
  action: z.string().min(1),
  targetType: RbacAuditTargetTypeSchema,
  targetId: z.string().min(1),
  beforeState: z.record(z.string(), z.unknown()).nullable(),
  afterState: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.number().int(),
});

const optionalPositiveIntQuery = (max?: number) => {
  const base = max ? z.coerce.number().int().min(1).max(max) : z.coerce.number().int().min(1);
  return z.preprocess((value) => (value === '' ? undefined : value), base.optional());
};

export const RbacAuditLogQuerySchema = z.object({
  page: optionalPositiveIntQuery(),
  limit: optionalPositiveIntQuery(100),
  targetType: RbacAuditTargetTypeSchema.optional(),
  actorNpm: z.string().trim().min(1).optional(),
});

const optionalTrimmedStringQuery = (max?: number) => {
  const base = max ? z.string().trim().min(1).max(max) : z.string().trim().min(1);
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    base.optional(),
  );
};

export const RbacMemberAccessFilterTypeSchema = z.enum(['all', 'superadmin', 'role', 'direct']);

export const RbacTrackedMemberSchema = z.object({
  npm: z.string(),
  name: z.string(),
  nama_panggilan: z.string(),
  major: z.string(),
  isSuperAdmin: z.boolean(),
  roles: z.array(AuthRoleSummarySchema),
  directPermissions: z.array(PermissionSchema),
  effectivePermissionCount: z.number().int().min(0),
});

export const RbacMembersQuerySchema = z.object({
  page: optionalPositiveIntQuery(),
  limit: optionalPositiveIntQuery(100),
  search: optionalTrimmedStringQuery(100),
  roleId: optionalTrimmedStringQuery(),
  accessType: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    RbacMemberAccessFilterTypeSchema.optional(),
  ),
});

/**
 * Returns true if every permission in `candidate` is contained in `held`.
 */
export function isPermissionSubset(
  candidate: readonly Permission[],
  held: readonly Permission[],
): boolean {
  const heldSet = new Set<Permission>(held);
  return candidate.every((permission) => heldSet.has(permission));
}

/**
 * Computes deduplicated effective permissions for a member.
 * Super admins implicitly receive all canonical permissions.
 */
export function computeEffectivePermissions(
  isSuperAdmin: boolean,
  rolePerms: readonly Permission[],
  directPerms: readonly Permission[],
): Permission[] {
  if (isSuperAdmin) {
    return [...PERMISSIONS];
  }
  const granted = new Set<Permission>([...rolePerms, ...directPerms]);
  return PERMISSIONS.filter((permission) => granted.has(permission));
}

// Types
export type PermissionCatalog = typeof PERMISSION_CATALOG;
export type AuthRoleSummary = z.infer<typeof AuthRoleSummarySchema>;
export type AuthUser = z.infer<typeof AuthUserSchema>;
export type RoleAssignedMember = z.infer<typeof RoleAssignedMemberSchema>;
export type RoleSummary = z.infer<typeof RoleSummarySchema>;
export type RoleDetail = z.infer<typeof RoleDetailSchema>;
export type RoleCreate = z.infer<typeof RoleCreateSchema>;
export type RoleUpdate = z.infer<typeof RoleUpdateSchema>;
export type MemberAccess = z.infer<typeof MemberAccessSchema>;
export type MemberAccessUpdate = z.infer<typeof MemberAccessUpdateSchema>;
export type RbacAuditTargetType = z.infer<typeof RbacAuditTargetTypeSchema>;
export type RbacAuditLog = z.infer<typeof RbacAuditLogSchema>;
export type RbacAuditLogQuery = z.infer<typeof RbacAuditLogQuerySchema>;
export type RbacMemberAccessFilterType = z.infer<typeof RbacMemberAccessFilterTypeSchema>;
export type RbacTrackedMember = z.infer<typeof RbacTrackedMemberSchema>;
export type RbacMembersQuery = z.infer<typeof RbacMembersQuerySchema>;
