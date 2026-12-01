import { describe, it, expect } from 'vitest';
import {
  PERMISSIONS,
  PermissionSchema,
  ADMIN_PRESET_PERMISSIONS,
  RoleCreateSchema,
  RoleAssignedMemberSchema,
  RbacTrackedMemberSchema,
  RbacMembersQuerySchema,
  isPermissionSubset,
  computeEffectivePermissions,
} from '@zenith/shared';

describe('RBAC contracts and anti-escalation helpers', () => {
  it('validates canonical permissions and rejects unknown permission keys', () => {
    expect(PermissionSchema.safeParse('gallery:create').success).toBe(true);
    expect(PermissionSchema.safeParse('gallery:nuke').success).toBe(false);
  });

  it('enforces lowercase kebab-case slugs in RoleCreateSchema', () => {
    const valid = RoleCreateSchema.safeParse({
      slug: 'media-editor',
      name: 'Media Editor',
      permissions: ['gallery:create', 'gallery:update'],
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.description).toBe('');
    }

    const uppercaseSlug = RoleCreateSchema.safeParse({
      slug: 'Media-Editor',
      name: 'Media Editor',
      permissions: ['gallery:create'],
    });
    expect(uppercaseSlug.success).toBe(false);

    const spaceSlug = RoleCreateSchema.safeParse({
      slug: 'media editor',
      name: 'Media Editor',
      permissions: ['gallery:create'],
    });
    expect(spaceSlug.success).toBe(false);
  });

  it('excludes governance permissions from ADMIN_PRESET_PERMISSIONS', () => {
    const governancePermissions = [
      'roles:read',
      'roles:create',
      'roles:update',
      'roles:delete',
      'members:assign_access',
      'rbac_audit:read',
    ] as const;

    for (const permission of governancePermissions) {
      expect(ADMIN_PRESET_PERMISSIONS).not.toContain(permission);
    }

    expect(ADMIN_PRESET_PERMISSIONS).toHaveLength(
      PERMISSIONS.length - governancePermissions.length,
    );
  });

  it('checks permission subsets accurately for anti-escalation', () => {
    expect(isPermissionSubset(['gallery:create'], ['gallery:create', 'gallery:update'])).toBe(true);
    expect(isPermissionSubset(['gallery:delete'], ['gallery:create'])).toBe(false);
    expect(isPermissionSubset([], ['gallery:create'])).toBe(true);
  });

  it('computes effective permissions for superadmins and regular members', () => {
    expect(computeEffectivePermissions(true, [], [])).toEqual([...PERMISSIONS]);
    expect(
      computeEffectivePermissions(false, ['gallery:create'], ['gallery:create', 'members:read_pii']),
    ).toEqual(['members:read_pii', 'gallery:create']);
  });

  it('validates RoleAssignedMemberSchema, RbacTrackedMemberSchema, and RbacMembersQuerySchema', () => {
    expect(
      RoleAssignedMemberSchema.safeParse({
        npm: '2606123456',
        name: 'Alice',
        nama_panggilan: 'Ali',
      }).success,
    ).toBe(true);

    expect(
      RoleAssignedMemberSchema.safeParse({
        npm: '2606123456',
        name: 'Alice',
        nama_panggilan: 'Ali',
        major: 'Ilmu Komputer',
        isSuperAdmin: true,
        assignedAt: 1700000000,
        assignedBy: { npm: '2606888572', name: 'Super Admin' },
      }).success,
    ).toBe(true);

    expect(
      RbacTrackedMemberSchema.safeParse({
        npm: '2606123456',
        name: 'Alice',
        nama_panggilan: 'Ali',
        major: 'Ilmu Komputer',
        isSuperAdmin: false,
        roles: [{ id: 'role-1', slug: 'editor', name: 'Editor' }],
        directPermissions: ['gallery:create'],
        effectivePermissionCount: 1,
      }).success,
    ).toBe(true);

    const parsedQuery = RbacMembersQuerySchema.parse({
      page: '',
      limit: '15',
      search: '  alice ',
      roleId: '',
      accessType: '',
    });
    expect(parsedQuery).toEqual({
      page: undefined,
      limit: 15,
      search: 'alice',
      roleId: undefined,
      accessType: undefined,
    });
  });
});
