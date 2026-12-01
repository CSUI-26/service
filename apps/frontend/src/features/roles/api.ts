import { api } from '@/lib/api';
import type {
  MemberAccess,
  MemberAccessUpdate,
  RbacAuditLog,
  RbacAuditTargetType,
  RbacMemberAccessFilterType,
  RbacTrackedMember,
  RoleCreate,
  RoleDetail,
  RoleSummary,
  RoleUpdate,
} from '@zenith/shared';

export interface RbacAuditLogListParams {
  page?: number;
  limit?: number;
  targetType?: RbacAuditTargetType;
  actorNpm?: string;
}

export interface PaginatedRbacAuditLogsResponse {
  data: RbacAuditLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface RbacTrackedMembersListParams {
  page?: number;
  limit?: number;
  search?: string;
  roleId?: string;
  accessType?: RbacMemberAccessFilterType;
}

export interface PaginatedRbacTrackedMembersResponse {
  data: RbacTrackedMember[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const rolesApi = {
  list: () => api<{ data: RoleSummary[] }>('/roles'),

  get: (id: string) => api<{ data: RoleDetail }>(`/roles/${encodeURIComponent(id)}`),

  create: (payload: RoleCreate) =>
    api<{ data: RoleDetail }>('/roles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  update: (id: string, payload: RoleUpdate) =>
    api<{ data: RoleDetail }>(`/roles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  remove: (id: string, force?: boolean) =>
    api<{ data: { id: string } }>(
      `/roles/${encodeURIComponent(id)}${force ? '?force=true' : ''}`,
      { method: 'DELETE' },
    ),

  getMemberAccess: (npm: string) =>
    api<{ data: MemberAccess }>(`/members/${encodeURIComponent(npm)}/access`),

  updateMemberAccess: (npm: string, payload: MemberAccessUpdate) =>
    api<{ data: MemberAccess }>(`/members/${encodeURIComponent(npm)}/access`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  listAuditLogs: (params: RbacAuditLogListParams = {}) => {
    const query = new URLSearchParams();
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    if (params.targetType) query.set('targetType', params.targetType);
    if (params.actorNpm?.trim()) query.set('actorNpm', params.actorNpm.trim());
    const qs = query.toString();
    return api<PaginatedRbacAuditLogsResponse>(`/rbac/audit-logs${qs ? `?${qs}` : ''}`);
  },

  listTrackedMembers: (params: RbacTrackedMembersListParams = {}) => {
    const query = new URLSearchParams();
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.roleId?.trim()) query.set('roleId', params.roleId.trim());
    if (params.accessType && params.accessType !== 'all') query.set('accessType', params.accessType);
    const qs = query.toString();
    return api<PaginatedRbacTrackedMembersResponse>(`/rbac/members${qs ? `?${qs}` : ''}`);
  },
};
