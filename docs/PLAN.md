# Granular Role-Based Access Control (Role Builder & Per-Permission Assignment) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace binary `user | admin` authorization in CSUI Zenith Service with granular `resource:action` RBAC featuring a Role Builder, multi-role + direct per-member grants, immutable `.env` Super Admins (`ADMIN_NPM_LIST`), strict anti-escalation guardrails, and RBAC audit logs.

**Architecture:** A canonical `resource:action` permission registry in `@zenith/shared` drives five new PostgreSQL tables (`roles`, `role_permissions`, `member_roles`, `member_permissions`, `rbac_audit_logs`), identity-only JWTs resolved live from PostgreSQL on `blockUnauthorized()` (and via `memberAuthCache` 30s TTL on `optionalAuth()` when `!isVercelRuntime()`, with targeted invalidation on Docker Compose), strict subset-based anti-escalation middleware on Fastify routes, and permission-gated React views reusing existing `shadcn/ui` primitives. Legacy `members.role` and `isAdmin` are migrated additively first and dropped cleanly once all callers switch over, keeping the monorepo buildable at every task boundary.

**Tech Stack:** TypeScript, Zod v4 (`@zenith/shared`), Fastify v5 + Drizzle ORM + PostgreSQL 16 + Vitest (`@zenith/backend`), React 19 + React Router + Tailwind CSS v4 + shadcn/ui + Radix UI + Oxlint + Vitest (`@zenith/frontend`).

**Spec:** [docs/PRD.md](file:///d:/Workspace/zenithservice/docs/PRD.md)

---

## Global Constraints

- **Zero new third-party dependencies:** Use native HTML `<input type="checkbox">` / `<button aria-pressed>`, existing `shadcn/ui` (`Table`, `Tabs`, `Dialog`, `Badge`, `Button`, `Card`, `Tooltip`, `Input`, `Label`, `Field`), existing patterns (`FormDialog`, `ConfirmDialog`, `ListState`, `EmptyState`, `PageHeader`), `createTtlCache`, and `db.transaction()`.
- **Atomic task ceiling:** Maximum **2 files** created or modified per task.
- **Super Admin invariant:** Keep `ADMIN_NPM_LIST` in `.env`. Env Super Admins get implicit `*` permissions, still require a `members` row (`isWhitelisted = true`), cannot be deleted via API, and cannot have profiles or access modified by non-Super Admins.
- **Anti-escalation invariant:** Non-Super Admins with `roles:*` or `members:assign_access` can only create, edit, delete, grant, or revoke roles/permissions that are a strict subset of their own `effectivePermissions`, and cannot edit themselves or any target holding permissions they lack.
- **UI/UX Design Tokens, Typography & Anti-Slop Rules** (from [apps/frontend/DESIGN.md](file:///d:/Workspace/zenithservice/apps/frontend/DESIGN.md), `ui-ux-pro-max`, and `miqdadbadjuber/anti-slop`):
  - **Tokens:** Use semantic Tailwind CSS v4 tokens only (`bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `text-primary`, `text-destructive`, `bg-muted/50`); zero hardcoded hex colors in `.tsx`.
  - **Typography Scale:** Page title `text-xl sm:text-2xl font-bold tracking-tight` (`Geist Variable`), section/card title `text-sm sm:text-base font-bold`, table header `text-[11px] uppercase tracking-wider text-muted-foreground`, body `text-xs sm:text-sm leading-relaxed` (`Inter`), permission keys / NPMs / counts / timestamps `font-mono text-xs tabular-nums` (`JetBrains Mono`).
  - **Accessibility & Structure (`ui-ux-pro-max`):** Use native `<input type="checkbox">` inside `<label>` or `<button type="button" aria-pressed>` with visible focus rings for all permission/role toggles (never clickable `<div>` or hover-only actions). Use semantic `<Table><TableHeader><TableBody><TableRow><TableCell>` for Role list, Permission Matrix, and Audit Logs. Enforce `min-h-10` / `44x44px` mobile touch targets and `aria-label` on all icon-only buttons.
  - **Anti-Slop (`miqdadbadjuber/anti-slop` + `DESIGN.md` R-01–R-04):** Keep admin tables flat and compact (no decorative gradients, sparkles, or marketing banners). Concise direct English copy with zero em-dashes/en-dashes, zero buzzwords ("unlock", "empower", "seamless", "robust"), and zero directional phrases. No `window.confirm` (use `ConfirmDialog`), no empty `catch` blocks, and comments only for non-obvious *why*.
- **Public contract preservation:** `apps/website` is read-only; unauthenticated `GET /api/v1/members`, `/programs`, `/courses`, `/achievements`, `/gallery`, and `/activities` payloads remain unchanged.

---

## Review Focus

1. **Immediate revocation across assigned members:** Updating a role's permissions or force-deleting an assigned role must invalidate `memberAuthCache` for every affected member NPM immediately (not only the actor), so revoked access returns `403` on the very next request. *(Pinned in Task 13 & Task 18)*
2. **Role slug uniqueness conflict error:** `apps/backend/src/app.ts` maps generic Postgres `23505` errors to `"Email already in use"`; `routes/roles.ts` must explicitly catch `23505` on role create/update and return `409 Conflict` with `"Role slug already exists"`. *(Pinned in Task 13 & Task 18)*
3. **Unwhitelisted `.env` Super Admin NPM:** An NPM present in `ADMIN_NPM_LIST` without a matching row in `members` must resolve to `isWhitelisted: false`, `isSuperAdmin: false`, `permissions: []`, and fail `requireWhitelisted()` / `requirePermission()` with `403`. *(Pinned in Task 5 & Task 18)*
4. **Indirect escalation via role edit/delete or target swap:** Non-Super Admins must receive `403` when editing or deleting an existing role whose *current* permissions exceed their own (even if the *proposed* permissions are a subset), when modifying their own access, or when altering a member whose current effective permissions exceed their own. *(Pinned in Task 13 & Task 18)*
5. **Read-only inbox viewer vs. moderator separation:** A member with `content_requests:read_all` (without `content_requests:manage`) can list and read other members' threads, but receives `403` when changing status, replying to another member's thread, or editing/deleting another member's request or message. *(Pinned in Task 12 & Task 18)*

---

## File Map

| Layer | File | Responsibility |
| --- | --- | --- |
| Shared | `packages/shared/src/rbac.ts` | Canonical `PERMISSIONS`, `PERMISSION_CATALOG`, `ADMIN_PRESET_PERMISSIONS`, Zod RBAC/Auth schemas, `isPermissionSubset`, `computeEffectivePermissions`. |
| Shared | `packages/shared/src/index.ts` | Re-export `./rbac.js`; make `AdminStatsSchema` counters optional; drop legacy `role` & `MemberRoleUpdateSchema` in final cleanup. |
| Backend DB | `apps/backend/src/db/schema.ts` | 5 new RBAC tables + relations; drop `members.role` after migration. |
| Backend DB | `apps/backend/drizzle/0008_granular_rbac.sql` + `meta/_journal.json` | Create RBAC tables, seed `"Admin"` preset role, migrate `members.role = 'admin'` rows, drop `members.role`. |
| Backend DB | `apps/backend/src/db/repositories/rbac.ts` + `repository.ts` | Batched access snapshot, transactional role CRUD, force-delete, member access update, RBAC audit log queries. |
| Backend Auth | `apps/backend/src/middleware/auth.ts` + `routes/auth.ts` | Identity-only JWT, cached DB permission resolution, `requirePermission`, `requireAnyPermission`, `members:read_pii` DOB gate, remove `PUT /members/:npm/role`. |
| Backend Routes | `routes/{programs,courses,achievements,gallery,activities,upload,members,adminStats,contentRequests,feedback,roles}.ts`, `app.ts` | Granular permission guards, env Super Admin protection, scoped `/admin/stats`, Role Builder + Member Access + Audit API. |
| Frontend Auth | `features/auth/{types,AuthProvider,PermissionRoute}.tsx`, `app/{navigation,router}.ts(x)`, `components/layout/AppHeader.tsx` | `hasPermission`, `hasAnyPermission`, `hasAdminAccess`, `PermissionRoute`, nav & route gating. |
| Frontend RBAC UI | `features/roles/{api.ts,PermissionMatrix.tsx,RoleFormDialog.tsx,RbacAuditTab.tsx,RolesPage.tsx,MemberAccessDialog.tsx}` | Role Builder page (`/admin/roles`), reusable accessible permission matrix, audit log table, member access modal. |
| Frontend Admin UI | `features/admin/AdminHubPage.tsx`, `features/members/{api,MemberFormDialog,MembersPage}.tsx`, `features/{programs,courses,achievements,gallery,activities,requests}/*Page.tsx` | Permission-scoped Admin Hub cards and domain Create/Edit/Delete/Manage Access controls. |

---

## Phase 1: Shared RBAC Contracts (`@zenith/shared`)

### Task 1: Canonical Permission Registry, RBAC Schemas & Pure Helpers

**Files:**
- Create: `packages/shared/src/rbac.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces (`@zenith/shared`):
  - `PERMISSIONS` (`readonly string[]` tuple of all 29 canonical `resource:action` keys from PRD §4)
  - `Permission`, `PermissionSchema`
  - `PERMISSION_CATALOG: readonly { domain: string; label: string; permissions: readonly { key: Permission; label: string; description: string }[] }[]`
  - `ADMIN_PRESET_PERMISSIONS: readonly Permission[]` (all 23 operational perms; excludes the 6 governance perms: `members:assign_access`, `roles:read`, `roles:create`, `roles:update`, `roles:delete`, `rbac_audit:read`)
  - `AuthRoleSummarySchema`, `AuthUserSchema` (`nama`, `npm?`, `nip?`, `email?`, `kd_org?`, `org?`, `isWhitelisted`, `isSuperAdmin`, `roles`, `permissions`)
  - `RoleSummarySchema`, `RoleDetailSchema`, `RoleCreateSchema`, `RoleUpdateSchema`
  - `MemberAccessSchema`, `MemberAccessUpdateSchema`
  - `RbacAuditLogSchema`, `RbacAuditLogQuerySchema`
  - `isPermissionSubset(candidate: readonly Permission[], held: readonly Permission[]): boolean`
  - `computeEffectivePermissions(isSuperAdmin: boolean, rolePerms: readonly Permission[], directPerms: readonly Permission[]): Permission[]`
  - `AdminStatsSchema` with all 8 numeric counters `.optional()`

- [ ] **Step 1: Create `packages/shared/src/rbac.ts`**
  Define `PERMISSIONS` with exact keys from PRD §4:
  - `programs:create`, `programs:update`, `programs:delete`
  - `courses:create`, `courses:update`, `courses:delete`
  - `members:create`, `members:update`, `members:delete`, `members:read_pii`, `members:assign_access`
  - `achievements:create`, `achievements:update`, `achievements:delete`
  - `gallery:create`, `gallery:update`, `gallery:delete`
  - `activities:create`, `activities:update`, `activities:delete`
  - `content_requests:read_all`, `content_requests:manage`
  - `feedback:read_all`, `feedback:manage`
  - `roles:read`, `roles:create`, `roles:update`, `roles:delete`, `rbac_audit:read`
  Define `RoleCreateSchema` (`slug`: `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`, `name`: `1..80`, `description`: `0..300`, `permissions`: unique array of `PermissionSchema`), `RoleUpdateSchema` (partial of create fields), `MemberAccessUpdateSchema` (`roleIds: z.array(z.string().min(1))`, `directPermissions: z.array(PermissionSchema)`), `RbacAuditLogSchema`, and pure functions `isPermissionSubset` and `computeEffectivePermissions`.
- [ ] **Step 2: Export RBAC module and make `AdminStatsSchema` fields optional in `packages/shared/src/index.ts`**
  Add `export * from './rbac.js';` and update `AdminStatsSchema` so each counter is `.optional()` (allowing scoped partial stats). Keep `MemberSchema.role` intact temporarily until Task 36.
- [ ] **Step 3: Verify build and typecheck**
  Run: `pnpm --filter @zenith/shared run build && pnpm --filter @zenith/shared run lint`
  Expected: Exit code `0`, `dist/rbac.d.ts` and `dist/index.d.ts` emitted with zero errors.
- [ ] **Step 4: Commit**
  `git add packages/shared/src/rbac.ts packages/shared/src/index.ts && git commit -m "feat(shared): add canonical RBAC permission catalog and schemas"`

---

### Task 2: Unit Tests for RBAC Contracts & Anti-Escalation Helpers

**Files:**
- Create: `apps/backend/src/__tests__/rbac-contracts.test.ts`

**Interfaces:**
- Consumes: `PERMISSIONS`, `PermissionSchema`, `ADMIN_PRESET_PERMISSIONS`, `RoleCreateSchema`, `isPermissionSubset`, `computeEffectivePermissions` from `@zenith/shared`.

- [ ] **Step 1: Write unit tests in `apps/backend/src/__tests__/rbac-contracts.test.ts`**
  Assert:
  - `PermissionSchema.safeParse('gallery:create').success === true` and `PermissionSchema.safeParse('gallery:nuke').success === false`.
  - `RoleCreateSchema` rejects uppercase/spaces in `slug` and accepts `'media-editor'`.
  - `ADMIN_PRESET_PERMISSIONS` excludes `'roles:read'`, `'roles:create'`, `'roles:update'`, `'roles:delete'`, `'members:assign_access'`, `'rbac_audit:read'`.
  - `isPermissionSubset(['gallery:create'], ['gallery:create', 'gallery:update']) === true`, `isPermissionSubset(['gallery:delete'], ['gallery:create']) === false`, `isPermissionSubset([], ['gallery:create']) === true`.
  - `computeEffectivePermissions(true, [], [])` returns all `PERMISSIONS`; `computeEffectivePermissions(false, ['gallery:create'], ['gallery:create', 'members:read_pii'])` returns deduplicated `['gallery:create', 'members:read_pii']`.
- [ ] **Step 2: Run unit tests**
  Run: `pnpm --filter @zenith/backend exec vitest run src/__tests__/rbac-contracts.test.ts`
  Expected: All assertions PASS.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/__tests__/rbac-contracts.test.ts && git commit -m "test(rbac): add contract and anti-escalation unit tests"`

---

## Phase 2: Backend Data Layer & Auth Core (`@zenith/backend`)

### Task 3: Drizzle Schema for RBAC Tables

**Files:**
- Modify: `apps/backend/src/db/schema.ts`

**Interfaces:**
- Produces (`apps/backend/src/db/schema.ts`): `roles`, `rolePermissions`, `memberRoles`, `memberPermissions`, `rbacAuditLogs` Drizzle tables + relations.

- [ ] **Step 1: Add the 5 RBAC tables and Drizzle relations to `apps/backend/src/db/schema.ts`**
  Match PRD §3.1 exactly:
  - `roles`: `id` text PK, `slug` text unique notNull, `name` text notNull, `description` text notNull default `''`, `createdAt` int, `updatedAt` int.
  - `rolePermissions`: `roleId` FK `roles.id` (`onDelete: 'cascade'`), `permission` text notNull, composite PK `(roleId, permission)`.
  - `memberRoles`: `memberNpm` FK `members.npm` (`onDelete: 'cascade'`), `roleId` FK `roles.id` (`onDelete: 'restrict'`), `assignedByNpm` FK `members.npm` (`onDelete: 'set null'`), `assignedAt` int, composite PK `(memberNpm, roleId)`, index on `roleId`.
  - `memberPermissions`: `memberNpm` FK `members.npm` (`onDelete: 'cascade'`), `permission` text notNull, `grantedByNpm` FK `members.npm` (`onDelete: 'set null'`), `grantedAt` int, composite PK `(memberNpm, permission)`.
  - `rbacAuditLogs`: `id` serial PK, `actorNpm` FK `members.npm` (`onDelete: 'set null'`), `action` text notNull, `targetType` text notNull, `targetId` text notNull, `beforeState` jsonb, `afterState` jsonb, `createdAt` int; indexes on `(createdAt)` and `(targetType, targetId)`.
  Keep `members.role` intact until Task 15 so existing code continues compiling.
- [ ] **Step 2: Verify TypeScript compilation**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/db/schema.ts && git commit -m "feat(db): define Drizzle schema for RBAC tables and audit logs"`

---

### Task 4: RBAC Repository & Barrel Export

**Files:**
- Create: `apps/backend/src/db/repositories/rbac.ts`
- Modify: `apps/backend/src/db/repository.ts`

**Interfaces:**
- Consumes: RBAC tables from `../schema.js`, `db` from `../client.js`, RBAC types from `@zenith/shared`.
- Produces (`apps/backend/src/db/repositories/rbac.ts`, re-exported by `repository.ts`):
  - `getMemberAccessSnapshot(npm: string): Promise<{ exists: boolean; roles: AuthRoleSummary[]; rolePermissions: Permission[]; directPermissions: Permission[] }>`
  - `getAllRolesWithCounts(): Promise<RoleSummary[]>`
  - `getRoleDetailById(id: string): Promise<RoleDetail | null>`
  - `getRolesByIds(ids: string[]): Promise<RoleSummary[]>`
  - `createRole(input: RoleCreate, actorNpm: string): Promise<RoleDetail>`
  - `updateRole(id: string, input: RoleUpdate, actorNpm: string): Promise<{ role: RoleDetail; affectedNpms: string[] } | null>`
  - `deleteRole(id: string, options: { force: boolean }, actorNpm: string): Promise<{ status: 'not_found' } | { status: 'conflict'; assignedMemberCount: number } | { status: 'deleted'; affectedNpms: string[] }>`
  - `updateMemberAccess(npm: string, input: MemberAccessUpdate, actorNpm: string): Promise<{ exists: boolean; access?: MemberAccess }>`
  - `getRbacAuditLogs(params: { page: number; limit: number; targetType?: 'role' | 'member_access'; actorNpm?: string }): Promise<{ data: RbacAuditLog[]; total: number; page: number; limit: number; totalPages: number }>`

- [ ] **Step 1: Implement `apps/backend/src/db/repositories/rbac.ts`**
  - Batch-load `role_permissions` and member counts with `inArray` (no N+1 queries).
  - Execute `createRole`, `updateRole`, `deleteRole`, and `updateMemberAccess` inside `db.transaction()` and insert an `rbac_audit_logs` record (`before_state`, `after_state`, `actor_npm`, `action`, `target_type`, `target_id`) inside the same transaction.
  - In `deleteRole`: count `member_roles` for `roleId`; if `count > 0 && !force`, return `{ status: 'conflict', assignedMemberCount: count }`; if `force`, collect `affectedNpms`, delete `member_roles` rows, delete `roles` row, log audit entry, return `{ status: 'deleted', affectedNpms }`.
  - Generate `roles.id` via `crypto.randomUUID()`.
- [ ] **Step 2: Export `./repositories/rbac.js` from `apps/backend/src/db/repository.ts`**
- [ ] **Step 3: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/backend/src/db/repositories/rbac.ts apps/backend/src/db/repository.ts && git commit -m "feat(rbac): add transactional RBAC repository and audit logging"`

---

### Task 5: Auth Middleware Permission Resolution & PII Gate

**Files:**
- Modify: `apps/backend/src/middleware/auth.ts`

**Interfaces:**
- Consumes: `getMemberAccessSnapshot` from `../db/repository.js`, `computeEffectivePermissions`, `Permission`, `AuthRoleSummary` from `@zenith/shared`, `ADMIN_NPM_LIST` and `isVercelRuntime` from `../config/auth.js`.
- Produces (`apps/backend/src/middleware/auth.ts`):
  - Updated `AuthUser` (`isWhitelisted`, `isSuperAdmin`, `roles: AuthRoleSummary[]`, `permissions: Permission[]`, plus temporary `isAdmin: boolean` removed in Task 15)
  - `invalidateMemberAuthCache(npm?: string): void`
  - `hasPermission(user: AuthUser | undefined, permission: Permission): boolean`
  - `hasAnyPermission(user: AuthUser | undefined, permissions: readonly Permission[]): boolean`
  - `requirePermission(permission: Permission)`
  - `requireAnyPermission(permissions: readonly Permission[])`
  - Updated `serializeMemberForViewer(member, user)` gating peer `dateOfBirth` on `hasPermission(user, 'members:read_pii')`

- [ ] **Step 1: Upgrade `toUser()` and middleware helpers in `apps/backend/src/middleware/auth.ts`**
  - Keep `blockUnauthorized()` calling `attachUserFromToken(req, token, false)` (live DB resolution -> immediate revocation on all protected routes).
  - Update `optionalAuth()` to call `attachUserFromToken(req, token, !isVercelRuntime())` so `memberAuthCache` (30s TTL, invalidated immediately on RBAC/member mutations) accelerates public member reads on Docker/VPS while never risking stale cross-isolate cache if `VERCEL=1` is ever set.
  - Resolve `snapshot = await repo.getMemberAccessSnapshot(payload.npm)`.
  - Compute `isWhitelisted = snapshot.exists`; `isSuperAdmin = isWhitelisted && ADMIN_NPM_LIST.includes(payload.npm)` (ensuring unwhitelisted env NPMs cannot bypass whitelist).
  - Compute `permissions = isWhitelisted ? computeEffectivePermissions(isSuperAdmin, snapshot.rolePermissions, snapshot.directPermissions) : []`.
  - Keep temporary `isAdmin = isSuperAdmin || permissions.length > 0` and `adminOnly()` until Task 15 deletes them after all routes migrate.
  - Implement `hasPermission`, `hasAnyPermission`, `requirePermission` (returns `403` with `{ error: 'Forbidden: missing required permission' }`), and `requireAnyPermission`.
  - Update `serializeMemberForViewer`: unauthenticated/non-whitelisted strips `email`, `role`, `dateOfBirth`; whitelisted peer without `hasPermission(user, 'members:read_pii')` strips `dateOfBirth`.
- [ ] **Step 2: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/middleware/auth.ts && git commit -m "feat(auth): resolve granular permissions in middleware and gate peer DOB on members:read_pii"`

---

### Task 6: Identity-Only Auth Callback & Legacy Role Endpoint Removal

**Files:**
- Modify: `apps/backend/src/routes/auth.ts`

**Interfaces:**
- Consumes: `getMemberAccessSnapshot` from `../db/repository.js`, `computeEffectivePermissions` from `@zenith/shared`, `ADMIN_NPM_LIST` from `../config/auth.js`.

- [ ] **Step 1: Refactor `apps/backend/src/routes/auth.ts`**
  - In `GET /api/v1/auth/callback`: resolve `snapshot = npm ? await repo.getMemberAccessSnapshot(npm) : null`; compute `isWhitelisted`, `isSuperAdmin = isWhitelisted && ADMIN_NPM_LIST.includes(npm!)`, `roles`, and `permissions`. Remove `repo.updateMemberRole` call.
  - Sign an identity-only JWT: `{ username, nama, npm, nip, kd_org, email, org }` (no `role`, `isAdmin`, `isSuperAdmin`, or `permissions` inside JWT).
  - Return full `sessionUser` (with `isWhitelisted`, `isSuperAdmin`, `roles`, `permissions`) in the JSON response body so `AuthCallbackPage` hydrates state immediately.
  - Remove `PUT /api/v1/members/:npm/role` endpoint completely.
- [ ] **Step 2: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/routes/auth.ts && git commit -m "feat(auth): switch to identity-only JWT and remove legacy member role endpoint"`

---

## Phase 3: Backend Domain Route Guards & RBAC API (`@zenith/backend`)

### Task 7: Granular Guards for Curriculum Routes (`programs`, `courses`)

**Files:**
- Modify: `apps/backend/src/routes/programs.ts`
- Modify: `apps/backend/src/routes/courses.ts`

**Interfaces:**
- Consumes: `requirePermission` from `../middleware/auth.js`.

- [ ] **Step 1: Replace `adminOnly()` in `programs.ts` and `courses.ts`**
  - `POST /api/v1/programs` -> `requirePermission('programs:create')`
  - `PUT /api/v1/programs/:id` -> `requirePermission('programs:update')`
  - `DELETE /api/v1/programs/:id` -> `requirePermission('programs:delete')`
  - `POST /api/v1/courses` -> `requirePermission('courses:create')`
  - `PUT /api/v1/courses/:id` -> `requirePermission('courses:update')`
  - `DELETE /api/v1/courses/:id` -> `requirePermission('courses:delete')`
- [ ] **Step 2: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/routes/programs.ts apps/backend/src/routes/courses.ts && git commit -m "feat(rbac): enforce granular permissions on program and course routes"`

---

### Task 8: Granular Guards for Showcase Routes (`achievements`, `gallery`)

**Files:**
- Modify: `apps/backend/src/routes/achievements.ts`
- Modify: `apps/backend/src/routes/gallery.ts`

**Interfaces:**
- Consumes: `requirePermission` from `../middleware/auth.js`.

- [ ] **Step 1: Replace `adminOnly()` in `achievements.ts` and `gallery.ts`**
  - `POST / PUT / DELETE /api/v1/achievements` -> `achievements:create`, `achievements:update`, `achievements:delete`.
  - `POST / PUT / DELETE /api/v1/gallery` -> `gallery:create`, `gallery:update`, `gallery:delete`.
- [ ] **Step 2: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/routes/achievements.ts apps/backend/src/routes/gallery.ts && git commit -m "feat(rbac): enforce granular permissions on achievement and gallery routes"`

---

### Task 9: Granular Guards for Activities & Upload Routes

**Files:**
- Modify: `apps/backend/src/routes/activities.ts`
- Modify: `apps/backend/src/routes/upload.ts`

**Interfaces:**
- Consumes: `requirePermission`, `requireAnyPermission`, `hasAnyPermission` from `../middleware/auth.js`.

- [ ] **Step 1: Replace `adminOnly()` in `activities.ts`**
  - `POST / PUT / DELETE /api/v1/activities` -> `activities:create`, `activities:update`, `activities:delete`.
- [ ] **Step 2: Replace `adminOnly()` and `req.user?.isAdmin` in `upload.ts`**
  - `POST /api/v1/upload/avatar`: allow self (`targetNpm === callerNpm`) OR `hasAnyPermission(req.user, ['members:create', 'members:update'])`.
  - `POST /api/v1/upload/achievement`: `requireAnyPermission(['achievements:create', 'achievements:update'])`.
  - `POST /api/v1/upload/gallery`: `requireAnyPermission(['gallery:create', 'gallery:update'])`.
  - `POST /api/v1/upload/activity`: `requireAnyPermission(['activities:create', 'activities:update'])`.
  - Leave `/api/v1/upload/request` on `requireWhitelisted()`.
- [ ] **Step 3: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/backend/src/routes/activities.ts apps/backend/src/routes/upload.ts && git commit -m "feat(rbac): enforce granular permissions on activities and upload routes"`

---

### Task 10: Members Route Hardening & Repository Cleanup

**Files:**
- Modify: `apps/backend/src/routes/members.ts`
- Modify: `apps/backend/src/db/repositories/members.ts`

**Interfaces:**
- Consumes: `requirePermission` from `../middleware/auth.js`, `ADMIN_NPM_LIST` from `../config/auth.js`.

- [ ] **Step 1: Enforce granular permissions & Super Admin guards in `apps/backend/src/routes/members.ts`**
  - `POST /api/v1/members`: `requirePermission('members:create')`; parse with `MemberCreateSchema.omit({ role: true })`.
  - `PUT /api/v1/members/:npm`: `requirePermission('members:update')`; if `ADMIN_NPM_LIST.includes(npm) && !req.user?.isSuperAdmin`, return `403` (`Forbidden: cannot modify superadmin member`); parse with `MemberUpdateSchema.omit({ role: true })`.
  - `DELETE /api/v1/members/:npm`: `requirePermission('members:delete')`; if `ADMIN_NPM_LIST.includes(npm)`, return `403` (`Forbidden: superadmin cannot be deleted`).
- [ ] **Step 2: Clean legacy role logic in `apps/backend/src/db/repositories/members.ts`**
  - Remove `role` from `mapMemberRow()` and `createMember()` insert values.
  - Delete `updateMemberRole()`.
- [ ] **Step 3: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/backend/src/routes/members.ts apps/backend/src/db/repositories/members.ts && git commit -m "feat(rbac): enforce granular member permissions and protect env superadmins"`

---

### Task 11: Scoped Admin Stats Repository & Route

**Files:**
- Modify: `apps/backend/src/db/repositories/adminStats.ts`
- Modify: `apps/backend/src/routes/adminStats.ts`

**Interfaces:**
- Consumes: `PERMISSIONS`, `Permission`, `AdminStats` from `@zenith/shared`, `requireAnyPermission`, `hasAnyPermission` from `../middleware/auth.js`.
- Produces: `getScopedAdminStats(allowedDomains: Set<keyof AdminStats>): Promise<AdminStats>`.

- [ ] **Step 1: Update `apps/backend/src/db/repositories/adminStats.ts`**
  Accept an optional domain filter (`domains?: ReadonlySet<keyof AdminStats>`), run `COUNT(*)` queries only for requested domains in parallel, and return an `AdminStats` object containing only those keys.
- [ ] **Step 2: Update `apps/backend/src/routes/adminStats.ts`**
  Gate with `[blockUnauthorized(), requireAnyPermission(PERMISSIONS)]`. Compute `allowedDomains` from caller's held domain permissions:
  - `programs`: any of `programs:create|update|delete`
  - `courses`: any of `courses:create|update|delete`
  - `members`: any of `members:create|update|delete|read_pii|assign_access`
  - `achievements`: any of `achievements:create|update|delete`
  - `galleryItems`: any of `gallery:create|update|delete`
  - `activities`: any of `activities:create|update|delete`
  - `openContentRequests`: `content_requests:read_all` or `content_requests:manage`
  - `openFeedbackThreads`: `feedback:read_all` or `feedback:manage`
- [ ] **Step 3: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/backend/src/db/repositories/adminStats.ts apps/backend/src/routes/adminStats.ts && git commit -m "feat(rbac): scope admin stats counts to caller permissions"`

---

### Task 12: Granular Inbox Guards for Content Requests & Feedback

**Files:**
- Modify: `apps/backend/src/routes/contentRequests.ts`
- Modify: `apps/backend/src/routes/feedback.ts`

**Interfaces:**
- Consumes: `hasPermission`, `hasAnyPermission` from `../middleware/auth.js`.

- [ ] **Step 1: Replace `req.user?.isAdmin` in `contentRequests.ts`**
  - `canReadAll = hasAnyPermission(req.user, ['content_requests:read_all', 'content_requests:manage'])`.
  - `canManage = hasPermission(req.user, 'content_requests:manage')`.
  - `GET /content-requests` & `GET /content-requests/:id`: use `canReadAll`.
  - `PUT /content-requests/:id`, `DELETE /content-requests/:id`, `POST/PUT/DELETE .../messages`: use `canManage` for cross-member ownership bypass, status transitions beyond `'closed'`, replying to resolved/closed threads, and `authorRole = canManage ? 'admin' : 'user'`.
- [ ] **Step 2: Apply the identical split in `feedback.ts`**
  Use `feedback:read_all` / `feedback:manage` symmetrically.
- [ ] **Step 3: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/backend/src/routes/contentRequests.ts apps/backend/src/routes/feedback.ts && git commit -m "feat(rbac): split read_all and manage permissions on inbox routes"`

---

### Task 13: RBAC Role Builder, Member Access & Audit Routes

**Files:**
- Create: `apps/backend/src/routes/roles.ts`
- Modify: `apps/backend/src/app.ts`

**Interfaces:**
- Consumes: RBAC repo methods from `../db/repository.js`, `ADMIN_NPM_LIST` from `../config/auth.js`, `requirePermission`, `requireAnyPermission`, `invalidateMemberAuthCache` from `../middleware/auth.js`, `PERMISSION_CATALOG`, `RoleCreateSchema`, `RoleUpdateSchema`, `MemberAccessUpdateSchema`, `isPermissionSubset`, `computeEffectivePermissions` from `@zenith/shared`.
- Produces: Registered routes from PRD §6:
  - `GET /api/v1/permissions`
  - `GET /api/v1/roles`, `GET /api/v1/roles/:id`, `POST /api/v1/roles`, `PUT /api/v1/roles/:id`, `DELETE /api/v1/roles/:id`
  - `GET /api/v1/members/:npm/access`, `PUT /api/v1/members/:npm/access`
  - `GET /api/v1/rbac/audit-logs`

- [ ] **Step 1: Implement `apps/backend/src/routes/roles.ts`**
  Enforce all PRD §5.3 & Review Focus invariants:
  - Catch Postgres `23505` on `POST /api/v1/roles` and `PUT /api/v1/roles/:id` and return `409` `{ error: 'Role slug already exists' }`.
  - **Role anti-escalation:** When `!req.user.isSuperAdmin`:
    - `POST`: require `isPermissionSubset(body.permissions, req.user.permissions)`.
    - `PUT`: load existing role; require `isPermissionSubset(existing.permissions, req.user.permissions)` AND (if `body.permissions` provided) `isPermissionSubset(body.permissions, req.user.permissions)`.
    - `DELETE`: load existing role; require `isPermissionSubset(existing.permissions, req.user.permissions)`.
  - **Delete-in-use:** `DELETE /api/v1/roles/:id` reads `?force=true`; on `{ status: 'conflict', assignedMemberCount }`, return `409` `{ error: 'Role is currently assigned to members', assignedMemberCount }`. On delete/update, call `invalidateMemberAuthCache(npm)` for every `affectedNpms` entry.
  - **Member access anti-escalation (`PUT /api/v1/members/:npm/access`):**
    - Validate all `roleIds` exist (`400` if any unknown role ID).
    - If `ADMIN_NPM_LIST.includes(npm) && !req.user.isSuperAdmin` -> `403`.
    - If `!req.user.isSuperAdmin`:
      - Block self-modification (`npm === req.user.npm`) -> `403`.
      - Load target's current access; require target's current effective permissions are a subset of `req.user.permissions` -> `403` otherwise.
      - Require every permission across proposed `roleIds` + `directPermissions` is a subset of `req.user.permissions` -> `403` otherwise.
    - Call `invalidateMemberAuthCache(npm)` after commit.
- [ ] **Step 2: Register `roleRoutes` in `apps/backend/src/app.ts`**
- [ ] **Step 3: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/backend/src/routes/roles.ts apps/backend/src/app.ts && git commit -m "feat(rbac): add role builder, member access, and audit log endpoints"`

---

## Phase 4: Migration, Legacy Removal & Backend Verification (`@zenith/backend`)

### Task 14: SQL Migration `0008_granular_rbac.sql` & Drizzle Journal

**Files:**
- Create: `apps/backend/drizzle/0008_granular_rbac.sql`
- Modify: `apps/backend/drizzle/meta/_journal.json`

**Interfaces:**
- Produces: Reversible-safe forward SQL migration registered as entry `idx: 8`, tag `0008_granular_rbac`.

- [ ] **Step 1: Write `apps/backend/drizzle/0008_granular_rbac.sql`**
  Using Drizzle `--> statement-breakpoint` separators:
  1. `CREATE TABLE IF NOT EXISTS` for `roles`, `role_permissions`, `member_roles` (`ON DELETE RESTRICT` on `role_id`), `member_permissions`, and `rbac_audit_logs` + indexes.
  2. Seed editable `"Admin"` preset role (`id = 'role-admin'`, `slug = 'admin'`, `name = 'Admin'`, `description = 'Operational administrator role with curriculum, member, showcase, and inbox access.'`) with `ON CONFLICT (slug) DO NOTHING`, and insert all 23 `ADMIN_PRESET_PERMISSIONS` into `role_permissions` (`ON CONFLICT DO NOTHING`).
  3. Backfill `member_roles` from `SELECT npm, 'role-admin' FROM members WHERE role = 'admin'` (`ON CONFLICT DO NOTHING`) — guarded by checking column existence or standard sequential migration.
  4. `DROP INDEX IF EXISTS idx_members_role;` and `ALTER TABLE members DROP COLUMN IF EXISTS role;`.
- [ ] **Step 2: Append entry `idx: 8` (`0008_granular_rbac`) to `apps/backend/drizzle/meta/_journal.json`**
- [ ] **Step 3: Run migration against local PostgreSQL (`docker compose -f compose.dev.yml up -d`)**
  Run: `pnpm db:migrate`
  Expected: Outputs `migrations applied successfully!` with exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/backend/drizzle/0008_granular_rbac.sql apps/backend/drizzle/meta/_journal.json && git commit -m "feat(db): add 0008_granular_rbac migration and seed Admin preset role"`

---

### Task 15: Drop Legacy `members.role` Column in Schema & Remove `adminOnly()`

**Files:**
- Modify: `apps/backend/src/db/schema.ts`
- Modify: `apps/backend/src/middleware/auth.ts`

**Interfaces:**
- Removes deprecated `members.role`, `idx_members_role`, `AuthUser.isAdmin`, and `adminOnly()`.

- [ ] **Step 1: Remove `role` column and `roleIdx` from `members` in `apps/backend/src/db/schema.ts`**
- [ ] **Step 2: Remove `isAdmin` and `adminOnly()` from `apps/backend/src/middleware/auth.ts`**
  Also remove `role` from `serializeMemberForViewer` destructuring if no longer on DB `Member` row.
- [ ] **Step 3: Verify build**
  Run: `pnpm --filter @zenith/backend run build`
  Expected: Exit code `0` (proves zero remaining backend callers of `adminOnly()` or `members.role`).
- [ ] **Step 4: Commit**
  `git add apps/backend/src/db/schema.ts apps/backend/src/middleware/auth.ts && git commit -m "refactor(backend): remove legacy members.role column and adminOnly middleware"`

---

### Task 16: Update Backend Test Seeder & Legacy API Integration Tests

**Files:**
- Modify: `apps/backend/src/__tests__/helpers/test-members.ts`
- Modify: `apps/backend/src/__tests__/api.test.ts`

**Interfaces:**
- Consumes: Updated `members` table without `role` column; `ADMIN_NPM_LIST` (`2606888572`).

- [ ] **Step 1: Update `apps/backend/src/__tests__/helpers/test-members.ts`**
  Remove `role` property from the 3 inserted fixture members (`2606888572` is Super Admin via `setup.ts` `ADMIN_NPM_LIST`; `2606990001` and `2606990002` are plain whitelisted members).
- [ ] **Step 2: Update legacy `role` assertions in `apps/backend/src/__tests__/api.test.ts`**
  - Update whitelisted `GET /api/v1/members` test to assert `email` is present and `role` is absent.
  - Replace the obsolete `PUT /api/v1/members/2606888572/role` test with asserting that `PUT /api/v1/members/2606888572/role` returns `404` and `PUT /api/v1/members/me` ignores injected `role`/`permissions` fields.
- [ ] **Step 3: Run updated integration tests**
  Run: `pnpm --filter @zenith/backend exec vitest run src/__tests__/api.test.ts`
  Expected: All tests in `api.test.ts` PASS.
- [ ] **Step 4: Commit**
  `git add apps/backend/src/__tests__/helpers/test-members.ts apps/backend/src/__tests__/api.test.ts && git commit -m "test(backend): update test fixtures and api tests for granular RBAC"`

---

### Task 17: Update Split Requests & DB Schema Tests

**Files:**
- Modify: `apps/backend/src/__tests__/split-requests-api.test.ts`
- Modify: `apps/backend/src/__tests__/db.test.ts`

**Interfaces:**
- Consumes: `content_requests:read_all`, `content_requests:manage`, `feedback:read_all`, `feedback:manage`, `members:read_pii`.

- [ ] **Step 1: Update any legacy `role` fixtures or assertions in `split-requests-api.test.ts` and `db.test.ts`**
  Ensure `split-requests-api.test.ts` verifies peer `dateOfBirth` visibility via `members:read_pii` and inbox moderation via `content_requests:manage` / `feedback:manage`, and `db.test.ts` does not reference dropped `updateMemberRole` or `member.role`.
- [ ] **Step 2: Run tests**
  Run: `pnpm --filter @zenith/backend exec vitest run src/__tests__/split-requests-api.test.ts src/__tests__/db.test.ts`
  Expected: PASS.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/__tests__/split-requests-api.test.ts apps/backend/src/__tests__/db.test.ts && git commit -m "test(backend): align split-requests and db tests with RBAC schema"`

---

### Task 18: Comprehensive RBAC API Integration Test Suite

**Files:**
- Create: `apps/backend/src/__tests__/rbac-api.test.ts`

**Interfaces:**
- Consumes: `createApp()` from `../app.js`, `signToken` from `../middleware/auth.js`, `ensureTestMembers` from `./helpers/test-members.js`.

- [ ] **Step 1: Write `apps/backend/src/__tests__/rbac-api.test.ts` covering all PRD §8 criteria & Review Focus items**
  Tests:
  1. **Granular enforcement:** Member with only `gallery:create` succeeds on `POST /api/v1/gallery` and `POST /api/v1/upload/gallery`; gets `403` on `DELETE /api/v1/gallery/:id`, `POST /api/v1/achievements`, and has peer `dateOfBirth` stripped on `GET /api/v1/members/:npm`.
  2. **Hybrid additive union & instant cache invalidation:** Assign Role A (`programs:update`) + direct `members:read_pii`; verify both work; revoke `members:read_pii` via `PUT /api/v1/members/:npm/access` and verify peer `dateOfBirth` is stripped immediately on the next request.
  3. **Role edit invalidates assigned members' cache (Review Focus #1):** Member gets `gallery:create` via a custom role; Super Admin updates the role to remove `gallery:create`; member immediately gets `403` on `POST /api/v1/gallery`.
  4. **Duplicate slug `409` & unknown permission `400` (Review Focus #2):** Duplicate slug returns `409` with `'Role slug already exists'`; invalid permission string returns `400`.
  5. **Unwhitelisted `.env` Super Admin (Review Focus #3):** Sign token for an NPM added to `ADMIN_NPM_LIST` (or non-existent NPM) that is absent from `members`; `GET /api/v1/auth/me` returns `isWhitelisted: false, isSuperAdmin: false, permissions: []`, and `POST /api/v1/roles` returns `403`.
  6. **Strict anti-escalation (Review Focus #4):** Non-Super Admin with `roles:create`, `roles:update`, `roles:delete`, `members:assign_access`, `gallery:create`:
     - `403` creating role with `members:delete`.
     - `403` updating or deleting an existing role that contains `courses:delete` (even if proposed body only has `gallery:create`).
     - `403` modifying own access or modifying a member holding `courses:delete`.
  7. **Env Super Admin protection:** `DELETE /api/v1/members/2606888572` -> `403` (even by another caller with `members:delete`); non-Super Admin `PUT /api/v1/members/2606888572` and `PUT /api/v1/members/2606888572/access` -> `403`.
  8. **Delete-in-use safety:** `DELETE /api/v1/roles/:id` while assigned returns `409` with `assignedMemberCount: 1`; `DELETE /api/v1/roles/:id?force=true` returns `200`, unassigns member, and invalidates their cache immediately.
  9. **Read-only inbox vs. moderator (Review Focus #5):** Member with `content_requests:read_all` only can `GET /api/v1/content-requests` across members, but gets `403` on `PUT /api/v1/content-requests/:otherId` status change and `DELETE`.
  10. **Scoped `/api/v1/admin/stats` & Audit Logs:** Member with `gallery:create` only receives `{ galleryItems }` on `GET /api/v1/admin/stats` (no `members`/`programs` keys); `GET /api/v1/rbac/audit-logs` returns `403` without `rbac_audit:read` and returns accurate `beforeState`/`afterState` entries for Super Admin.
- [ ] **Step 2: Run full backend test suite**
  Run: `pnpm --filter @zenith/backend test`
  Expected: All backend test files PASS with zero failures.
- [ ] **Step 3: Commit**
  `git add apps/backend/src/__tests__/rbac-api.test.ts && git commit -m "test(rbac): add comprehensive RBAC integration and anti-escalation tests"`

---

## Phase 5: Frontend Auth Core, Guards & Admin Hub (`@zenith/frontend`)

### Task 19: Frontend Auth Types & `AuthProvider` Permission Helpers

**Files:**
- Modify: `apps/frontend/src/features/auth/types.ts`
- Modify: `apps/frontend/src/features/auth/AuthProvider.tsx`

**Interfaces:**
- Consumes: `AuthRoleSummary`, `Permission` from `@zenith/shared`.
- Produces (`apps/frontend/src/features/auth/AuthProvider.tsx`):
  - `AuthUser` with `roles: AuthRoleSummary[]`, `permissions: Permission[]`, `isSuperAdmin: boolean` (plus temporary optional `isAdmin?: boolean` removed in Task 36).
  - `AuthState` additions: `hasPermission: (permission: Permission) => boolean`, `hasAnyPermission: (permissions: readonly Permission[]) => boolean`, `hasAdminAccess: boolean`.

- [ ] **Step 1: Update `apps/frontend/src/features/auth/types.ts`**
  Add `roles: AuthRoleSummary[]` and `permissions: Permission[]`; make `isAdmin?: boolean` optional (transitional until Task 36).
- [ ] **Step 2: Add memoized permission helpers to `apps/frontend/src/features/auth/AuthProvider.tsx`**
  - `hasPermission(p)`: returns `Boolean(user?.isWhitelisted && (user.isSuperAdmin || user.permissions?.includes(p)))`.
  - `hasAnyPermission(ps)`: returns `Boolean(user?.isWhitelisted && (user.isSuperAdmin || ps.some((p) => user.permissions?.includes(p))))`.
  - `hasAdminAccess`: `Boolean(user?.isWhitelisted && (user.isSuperAdmin || (user.permissions?.length ?? 0) > 0))`.
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/auth/types.ts apps/frontend/src/features/auth/AuthProvider.tsx && git commit -m "feat(frontend): add permission helpers to AuthProvider"`

---

### Task 20: `PermissionRoute` Guard & Navigation Metadata

**Files:**
- Create: `apps/frontend/src/features/auth/PermissionRoute.tsx`
- Modify: `apps/frontend/src/app/navigation.ts`

**Interfaces:**
- Consumes: `useAuth` from `@/features/auth/useAuth`, `isAdminSubRoute` from `@/app/navigation`, `Permission` from `@zenith/shared`.
- Produces: `PermissionRoute({ anyOf, allOf, children }: { anyOf?: readonly Permission[]; allOf?: readonly Permission[]; children: ReactNode })`.

- [ ] **Step 1: Create `apps/frontend/src/features/auth/PermissionRoute.tsx`**
  - Loading -> `<RouteFallback label="Checking session" />`.
  - `!user` -> `<Navigate to="/login" replace state={{ from: location.pathname }} />`.
  - `!user.isWhitelisted` -> `<Navigate to="/access-denied" replace />`.
  - Authorization check: if `allOf` is passed, require every permission; else if `anyOf` is passed, require `hasAnyPermission(anyOf)`; else require `hasAdminAccess`. Redirect to `/my-profile` on failure.
  - Render the `Back to Admin Hub` sub-route nav bar when `isAdminSubRoute(location.pathname)` is true.
- [ ] **Step 2: Update `apps/frontend/src/app/navigation.ts`**
  Add `'/admin/roles'` to `ADMIN_SUB_ROUTES`. Replace `requireAdmin?: boolean` with `requireAdminAccess?: boolean` on `NavItem` and `navItems`.
- [ ] **Step 3: Verify lint**
  Run: `pnpm --filter @zenith/frontend run lint`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/auth/PermissionRoute.tsx apps/frontend/src/app/navigation.ts && git commit -m "feat(frontend): add PermissionRoute guard and admin roles nav path"`

---

### Task 21: Wire `PermissionRoute` into Router & `hasAdminAccess` into `AppHeader`

**Files:**
- Modify: `apps/frontend/src/app/router.tsx`
- Modify: `apps/frontend/src/components/layout/AppHeader.tsx`

**Interfaces:**
- Consumes: `PermissionRoute` from `@/features/auth/PermissionRoute`, `hasAdminAccess` from `useAuth()`.

- [ ] **Step 1: Replace `AdminRoute` with `PermissionRoute` in `apps/frontend/src/app/router.tsx`**
  Map each route to its exact domain `anyOf` permissions:
  - `/admin` -> `<PermissionRoute>` (any ≥1 management permission)
  - `/programs` -> `anyOf={['programs:create', 'programs:update', 'programs:delete']}`
  - `/courses` -> `anyOf={['courses:create', 'courses:update', 'courses:delete']}`
  - `/members` -> `anyOf={['members:create', 'members:update', 'members:delete', 'members:read_pii', 'members:assign_access']}`
  - `/achievements` -> `anyOf={['achievements:create', 'achievements:update', 'achievements:delete']}`
  - `/gallery` -> `anyOf={['gallery:create', 'gallery:update', 'gallery:delete']}`
  - `/activities` -> `anyOf={['activities:create', 'activities:update', 'activities:delete']}`
  - `/admin/requests` -> `anyOf={['content_requests:read_all', 'content_requests:manage', 'feedback:read_all', 'feedback:manage']}`
- [ ] **Step 2: Update `apps/frontend/src/components/layout/AppHeader.tsx`**
  Filter `memberItems` / `adminItems` using `item.requireAdminAccess`, and render the Admin dropdown section when `hasAdminAccess && adminItems.length > 0`.
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/app/router.tsx apps/frontend/src/components/layout/AppHeader.tsx && git commit -m "feat(frontend): enforce PermissionRoute in router and hasAdminAccess in header"`

---

### Task 22: Delete Legacy `AdminRoute` & Update Guard Tests

**Files:**
- Modify (Delete): `apps/frontend/src/features/auth/AdminRoute.tsx`
- Modify: `apps/frontend/src/features/auth/AdminRoute.test.tsx`

**Interfaces:**
- Consumes: `PermissionRoute` from `@/features/auth/PermissionRoute`.

- [ ] **Step 1: Delete `apps/frontend/src/features/auth/AdminRoute.tsx`**
- [ ] **Step 2: Update `apps/frontend/src/features/auth/AdminRoute.test.tsx`**
  Test `PermissionRoute` for:
  - Super Admin passes any `anyOf`/`allOf` guard.
  - Member with `gallery:create` enters `/gallery` (shows `Back to Admin Hub`), gets redirected to `/my-profile` on `/members` (`members:*`).
  - Member with 0 permissions gets redirected to `/my-profile` on `/admin`.
  - Mobile header renders `Admin Hub` when `hasAdminAccess` is true and hides it when false.
- [ ] **Step 3: Run guard tests**
  Run: `pnpm --filter @zenith/frontend exec vitest run src/features/auth/AdminRoute.test.tsx`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git add -A apps/frontend/src/features/auth/AdminRoute.tsx apps/frontend/src/features/auth/AdminRoute.test.tsx && git commit -m "refactor(frontend): remove legacy AdminRoute and update permission route tests"`

---

### Task 23: Permission-Scoped Admin Hub & Tests

**Files:**
- Modify: `apps/frontend/src/features/admin/AdminHubPage.tsx`
- Modify: `apps/frontend/src/features/admin/AdminHubPage.test.tsx`

**Interfaces:**
- Consumes: `useAuth()` (`hasAnyPermission`), `AdminStats` (optional counters) from `@zenith/shared`.

- [ ] **Step 1: Scope module cards in `apps/frontend/src/features/admin/AdminHubPage.tsx`**
  - Add `requiredAnyOf: readonly Permission[]` to each `ADMIN_MODULES` entry.
  - Add a new **Roles & Access** card (`/admin/roles`, `ShieldCheck` icon, `requiredAnyOf: ['roles:read']`, description: `"Build custom roles, assign permissions, and review RBAC audit logs."`).
  - Filter `ADMIN_MODULES` via `hasAnyPermission(mod.requiredAnyOf)`.
  - Guard `formatMetric(stats)` for optional counters (hide badge if counter is `undefined`, e.g., for Roles & Access or partially scoped responses).
- [ ] **Step 2: Update `apps/frontend/src/features/admin/AdminHubPage.test.tsx`**
  Wrap renders in `AuthContext.Provider`; test both a Super Admin (sees all 8 cards including `Roles & Access`) and a Gallery-only member (sees only `Gallery` card with `25 items` and does not see `Members` or `Roles & Access`).
- [ ] **Step 3: Run AdminHubPage tests**
  Run: `pnpm --filter @zenith/frontend exec vitest run src/features/admin/AdminHubPage.test.tsx`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/admin/AdminHubPage.tsx apps/frontend/src/features/admin/AdminHubPage.test.tsx && git commit -m "feat(frontend): scope Admin Hub cards to caller permissions and add Roles link"`

---

## Phase 6: Role Builder & Member Access Management UI (`@zenith/frontend`)

### Task 24: RBAC API Client & Accessible `PermissionMatrix` Component

**Files:**
- Create: `apps/frontend/src/features/roles/api.ts`
- Create: `apps/frontend/src/features/roles/PermissionMatrix.tsx`

**Interfaces:**
- Consumes: `api` from `@/lib/api`, `PERMISSION_CATALOG`, `Permission`, `RoleSummary`, `RoleDetail`, `RoleCreate`, `RoleUpdate`, `MemberAccess`, `MemberAccessUpdate`, `RbacAuditLog` from `@zenith/shared`.
- Produces:
  - `rolesApi`: `list()`, `get(id)`, `create(payload)`, `update(id, payload)`, `remove(id, force?)`, `getMemberAccess(npm)`, `updateMemberAccess(npm, payload)`, `listAuditLogs(params)`.
  - `PermissionMatrix({ selected, onChange, allowedPermissions, inheritedPermissions, disabled }: PermissionMatrixProps)`.

- [ ] **Step 1: Create `apps/frontend/src/features/roles/api.ts`**
  Thin wrappers around `api()` matching PRD §6 endpoints (`DELETE /roles/${id}${force ? '?force=true' : ''}`).
- [ ] **Step 2: Create `apps/frontend/src/features/roles/PermissionMatrix.tsx`**
  - Render domain-grouped rows inside a semantic `<Table>` (`TableHeader` / `TableBody` / `TableRow` / `TableCell`) using `PERMISSION_CATALOG`.
  - Each domain row includes a native `<input type="checkbox">` domain toggle (sets indeterminate state via ref when partially selected) and individual `<label>` + `<input type="checkbox">` controls for each permission key (`font-mono text-xs` key badge + concise label, `min-h-10` tap target, visible `focus-visible:ring-2 focus-visible:ring-ring`).
  - Disable any permission not in `allowedPermissions` (for non-Super Admin anti-escalation) with a `Tooltip` explaining `"You can only grant permissions you hold."`.
  - When `inheritedPermissions` is supplied (in Member Access Editor), render a subtle `"From role"` `<Badge variant="secondary">` next to inherited keys.
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/roles/api.ts apps/frontend/src/features/roles/PermissionMatrix.tsx && git commit -m "feat(frontend): add RBAC API client and accessible PermissionMatrix component"`

---

### Task 25: Role Form Dialog & RBAC Audit Log Tab

**Files:**
- Create: `apps/frontend/src/features/roles/RoleFormDialog.tsx`
- Create: `apps/frontend/src/features/roles/RbacAuditTab.tsx`

**Interfaces:**
- Consumes: `FormDialog`, `ListState`, `EmptyState`, `Table`, `Badge`, `Paginator`, `PermissionMatrix`, `rolesApi`, `RoleCreateSchema`.
- Produces: `RoleFormDialog`, `RbacAuditTab`.

- [ ] **Step 1: Create `apps/frontend/src/features/roles/RoleFormDialog.tsx`**
  - Built on `FormDialog` + `react-hook-form` + `zodResolver(RoleCreateSchema)`.
  - Fields: `name` (auto-generates `slug` when creating unless edited), `slug` (`font-mono`), `description`, and `<PermissionMatrix>` constrained to `actorAllowedPermissions` (`PERMISSIONS` for Super Admin, else `user.permissions`).
  - Show inline field validation errors near each input (`Field` + error text).
- [ ] **Step 2: Create `apps/frontend/src/features/roles/RbacAuditTab.tsx`**
  - Fetches `rolesApi.listAuditLogs({ page, limit: 15, targetType })` with `Select` filter (`All`, `Role`, `Member Access`).
  - Renders via `ListState` + semantic `<Table>`: Timestamp (`font-mono tabular-nums`), Actor NPM (`font-mono`), Action (`Badge`), Target (`font-mono`), and compact summary of permission/role diff (added/removed counts or keys).
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/roles/RoleFormDialog.tsx apps/frontend/src/features/roles/RbacAuditTab.tsx && git commit -m "feat(frontend): add RoleFormDialog and RbacAuditTab components"`

---

### Task 26: Role Builder Page (`/admin/roles`) & Route Registration

**Files:**
- Create: `apps/frontend/src/features/roles/RolesPage.tsx`
- Modify: `apps/frontend/src/app/router.tsx`

**Interfaces:**
- Consumes: `rolesApi`, `RoleFormDialog`, `RbacAuditTab`, `ConfirmDialog`, `ListState`, `PageHeader`, `Tabs`, `Table`, `useAuth()`.

- [ ] **Step 1: Create `apps/frontend/src/features/roles/RolesPage.tsx`**
  - Uses `PageHeader` (`title="Roles & Access"`, concise English description, `"Create role"` button gated by `hasPermission('roles:create')`).
  - Uses `Tabs` (`Roles` tab always visible; `Audit Log` tab visible when `hasPermission('rbac_audit:read')`).
  - Roles `<Table>` columns: Role Name & Slug (`font-mono`), Description, Permissions count (`font-mono tabular-nums`), Assigned Members (`font-mono tabular-nums`), Actions (Edit gated by `roles:update`, Delete gated by `roles:delete`; disable Edit/Delete with tooltip for non-Super Admins when role permissions are not a subset of actor's own permissions).
  - Delete flow: opens `ConfirmDialog`; if `rolesApi.remove(id, false)` returns `409` with `assignedMemberCount`, transitions the dialog state to display `"This role is assigned to N member(s). Force delete will unassign all of them."` and confirms with `rolesApi.remove(id, true)`.
- [ ] **Step 2: Register lazy `/admin/roles` route in `apps/frontend/src/app/router.tsx`**
  Add `<Route path="admin/roles" element={<PermissionRoute anyOf={['roles:read']}><RolesPage /></PermissionRoute>} />`.
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/roles/RolesPage.tsx apps/frontend/src/app/router.tsx && git commit -m "feat(frontend): add Role Builder page at /admin/roles"`

---

### Task 27: Role Builder Page Tests

**Files:**
- Create: `apps/frontend/src/features/roles/RolesPage.test.tsx`

**Interfaces:**
- Consumes: `RolesPage`, `rolesApi`, `AuthContext`.

- [ ] **Step 1: Write `apps/frontend/src/features/roles/RolesPage.test.tsx`**
  Assert:
  - Renders role table with permission counts and member counts.
  - Creates a custom role via `RoleFormDialog` using checkbox toggles in `PermissionMatrix` and calls `rolesApi.create`.
  - Delete-in-use `409` prompts force-unassign confirmation and calls `rolesApi.remove(id, true)` on confirm.
  - Non-Super Admin sees unheld permissions disabled in `PermissionMatrix` and does not see `Audit Log` tab without `rbac_audit:read`.
- [ ] **Step 2: Run Role Builder tests**
  Run: `pnpm --filter @zenith/frontend exec vitest run src/features/roles/RolesPage.test.tsx`
  Expected: PASS.
- [ ] **Step 3: Commit**
  `git add apps/frontend/src/features/roles/RolesPage.test.tsx && git commit -m "test(frontend): add Role Builder UI tests"`

---

### Task 28: `MemberAccessDialog` & Legacy `membersApi.updateRole` Removal

**Files:**
- Create: `apps/frontend/src/features/roles/MemberAccessDialog.tsx`
- Modify: `apps/frontend/src/features/members/api.ts`

**Interfaces:**
- Consumes: `rolesApi`, `PermissionMatrix`, `FormDialog` / `Dialog`, `Badge`, `useAuth()`.
- Produces: `MemberAccessDialog({ member, open, onOpenChange, onSaved })`.

- [ ] **Step 1: Create `apps/frontend/src/features/roles/MemberAccessDialog.tsx`**
  - On open, fetches `rolesApi.getMemberAccess(member.npm)` and `rolesApi.list()` in parallel.
  - If target `isSuperAdmin`, displays a locked `"Super Admin (.env)"` `<Badge>` and disables editing controls when caller is not a Super Admin.
  - Section 1: Multi-select **Assigned Roles** using native `<input type="checkbox">` inside `<label>` rows (showing role name, slug, and permission count; disabling roles whose permissions exceed a non-Super Admin actor's own).
  - Section 2: **Direct Permission Grants** rendered via `<PermissionMatrix>` with `inheritedPermissions` from selected roles and `allowedPermissions` from actor.
  - Section 3: Read-only **Effective Permissions** count & summary distinguishing role-inherited vs. direct grants.
  - Submit calls `rolesApi.updateMemberAccess(member.npm, { roleIds, directPermissions })`, toasts success, and calls `onSaved()`.
- [ ] **Step 2: Remove `updateRole` from `apps/frontend/src/features/members/api.ts`**
- [ ] **Step 3: Verify lint**
  Run: `pnpm --filter @zenith/frontend run lint`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/roles/MemberAccessDialog.tsx apps/frontend/src/features/members/api.ts && git commit -m "feat(frontend): add MemberAccessDialog and remove legacy updateRole client call"`

---

### Task 29: Wire Granular Permissions & `MemberAccessDialog` into Members Management

**Files:**
- Modify: `apps/frontend/src/features/members/MemberFormDialog.tsx`
- Modify: `apps/frontend/src/features/members/MembersPage.tsx`

**Interfaces:**
- Consumes: `MemberAccessDialog`, `useAuth()` (`hasPermission`).

- [ ] **Step 1: Clean `apps/frontend/src/features/members/MemberFormDialog.tsx`**
  - Remove legacy `roleOverride`, `savingRole`, `handleRoleChange`, and the inline `Account Role` `<Select>` section.
  - Replace `isAdmin?: boolean` prop with `canDelete?: boolean` (for the delete button inside the dialog footer).
- [ ] **Step 2: Gate actions and wire access dialog in `apps/frontend/src/features/members/MembersPage.tsx`**
  - Compute `canCreate = hasPermission('members:create')`, `canUpdate = hasPermission('members:update')`, `canDelete = hasPermission('members:delete')`, `canAssignAccess = hasPermission('members:assign_access')`.
  - Gate `"Add member"` button & `n` shortcut on `canCreate`; gate Edit button on `canUpdate`; gate Delete button on `canDelete`; add `"Manage access"` icon button (`Shield` icon, `aria-label={`Manage access for ${member.name}`}`) gated on `canAssignAccess` that opens `<MemberAccessDialog>`.
  - Hide Actions column when none of `canUpdate || canDelete || canAssignAccess` is true.
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/members/MemberFormDialog.tsx apps/frontend/src/features/members/MembersPage.tsx && git commit -m "feat(frontend): gate member actions by permission and wire MemberAccessDialog"`

---

### Task 30: Update Members & MyProfile Tests

**Files:**
- Modify: `apps/frontend/src/features/members/MembersPage.test.tsx`
- Modify: `apps/frontend/src/features/members/MyProfilePage.test.tsx`

**Interfaces:**
- Consumes: Updated `useAuth` shape (`permissions`, `roles`, `isSuperAdmin`, `hasPermission`, `hasAnyPermission`, `hasAdminAccess`).

- [ ] **Step 1: Update mocks and add granular button visibility tests in `MembersPage.test.tsx`**
  - Verify a user with `members:assign_access` only sees `"Manage access"` button and does not see `"Add member"` or Delete buttons.
  - Verify a user with `members:create` + `members:update` + `members:delete` sees CRUD controls.
- [ ] **Step 2: Update `useAuth` mock in `MyProfilePage.test.tsx`**
  Remove legacy `isAdmin` field; provide `roles: []`, `permissions: []`, `isSuperAdmin: false`, and helper functions.
- [ ] **Step 3: Run member tests**
  Run: `pnpm --filter @zenith/frontend exec vitest run src/features/members/MembersPage.test.tsx src/features/members/MyProfilePage.test.tsx`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/members/MembersPage.test.tsx apps/frontend/src/features/members/MyProfilePage.test.tsx && git commit -m "test(frontend): update member and profile tests for granular permissions"`

---

## Phase 7: Domain Action Gating, Final Cleanup & Full Verification

### Task 31: Permission-Gated Actions on Curriculum Pages (`ProgramsPage`, `CoursesPage`)

**Files:**
- Modify: `apps/frontend/src/features/programs/ProgramsPage.tsx`
- Modify: `apps/frontend/src/features/courses/CoursesPage.tsx`

**Interfaces:**
- Consumes: `useAuth()` (`hasPermission`).

- [ ] **Step 1: Gate Create / Edit / Delete controls and `n` shortcut in `ProgramsPage.tsx`**
  Check `programs:create`, `programs:update`, `programs:delete`.
- [ ] **Step 2: Gate Create / Edit / Delete controls and `n` shortcut in `CoursesPage.tsx`**
  Check `courses:create`, `courses:update`, `courses:delete`.
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/programs/ProgramsPage.tsx apps/frontend/src/features/courses/CoursesPage.tsx && git commit -m "feat(frontend): gate program and course actions by granular permissions"`

---

### Task 32: Permission-Gated Actions on Achievements Page & Tests

**Files:**
- Modify: `apps/frontend/src/features/achievements/AchievementsPage.tsx`
- Modify: `apps/frontend/src/features/achievements/AchievementsPage.test.tsx`

**Interfaces:**
- Consumes: `useAuth()` (`hasPermission`), `AuthContext`.

- [ ] **Step 1: Gate Create / Edit / Delete controls in `AchievementsPage.tsx`**
  Check `achievements:create`, `achievements:update`, `achievements:delete`.
- [ ] **Step 2: Wrap `AchievementsPage.test.tsx` in `AuthContext.Provider` and add granular test**
  Verify existing full-permission flows pass and a `achievements:create`-only user sees `"Add achievement"` without Delete buttons.
- [ ] **Step 3: Run achievements tests**
  Run: `pnpm --filter @zenith/frontend exec vitest run src/features/achievements/AchievementsPage.test.tsx`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/achievements/AchievementsPage.tsx apps/frontend/src/features/achievements/AchievementsPage.test.tsx && git commit -m "feat(frontend): gate achievement actions by granular permissions"`

---

### Task 33: Permission-Gated Actions on Gallery & Activities Pages

**Files:**
- Modify: `apps/frontend/src/features/gallery/GalleryPage.tsx`
- Modify: `apps/frontend/src/features/activities/ActivitiesPage.tsx`

**Interfaces:**
- Consumes: `useAuth()` (`hasPermission`).

- [ ] **Step 1: Gate Create / Edit / Delete controls in `GalleryPage.tsx`**
  Check `gallery:create`, `gallery:update`, `gallery:delete`.
- [ ] **Step 2: Gate Create / Edit / Delete controls in `ActivitiesPage.tsx`**
  Check `activities:create`, `activities:update`, `activities:delete`.
- [ ] **Step 3: Verify lint and build**
  Run: `pnpm --filter @zenith/frontend run lint && pnpm --filter @zenith/frontend run build`
  Expected: Exit code `0`.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/gallery/GalleryPage.tsx apps/frontend/src/features/activities/ActivitiesPage.tsx && git commit -m "feat(frontend): gate gallery and activity actions by granular permissions"`

---

### Task 34: Update Gallery & Activities Page Tests

**Files:**
- Modify: `apps/frontend/src/features/gallery/GalleryAndActivitiesPage.test.tsx`

**Interfaces:**
- Consumes: `AuthContext`, `GalleryPage`, `ActivitiesPage`.

- [ ] **Step 1: Wrap renders in `AuthContext.Provider` and add granular hiding test**
  Verify a user with `gallery:create` + `gallery:update` sees Add and Edit buttons on `GalleryPage` without Delete buttons.
- [ ] **Step 2: Run gallery & activities tests**
  Run: `pnpm --filter @zenith/frontend exec vitest run src/features/gallery/GalleryAndActivitiesPage.test.tsx`
  Expected: PASS.
- [ ] **Step 3: Commit**
  `git add apps/frontend/src/features/gallery/GalleryAndActivitiesPage.test.tsx && git commit -m "test(frontend): update gallery and activities tests for granular permissions"`

---

### Task 35: Granular Inbox Tabs on `AdminRequestsPage` & Tests

**Files:**
- Modify: `apps/frontend/src/features/requests/AdminRequestsPage.tsx`
- Modify: `apps/frontend/src/features/requests/RequestsPages.test.tsx`

**Interfaces:**
- Consumes: `useAuth()` (`hasPermission`, `hasAnyPermission`).

- [ ] **Step 1: Scope tabs and moderation mode in `AdminRequestsPage.tsx`**
  - Show Content Requests tab when `hasAnyPermission(['content_requests:read_all', 'content_requests:manage'])`; pass `isAdmin={hasPermission('content_requests:manage')}` to `ContentRequestsAdminTab` (reusing `ThreadConversationDialog` with zero prop churn).
  - Show Feedback tab when `hasAnyPermission(['feedback:read_all', 'feedback:manage'])`; pass `isAdmin={hasPermission('feedback:manage')}` to `FeedbackAdminTab`.
  - Default active tab to whichever tab is permitted.
- [ ] **Step 2: Update `RequestsPages.test.tsx`**
  Update `AuthContext` fixtures to use `permissions` / `roles` / `isSuperAdmin` / helper functions, and assert a `content_requests:read_all`-only user sees Content Requests without moderation controls or the Feedback tab.
- [ ] **Step 3: Run requests tests**
  Run: `pnpm --filter @zenith/frontend exec vitest run src/features/requests/RequestsPages.test.tsx`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git add apps/frontend/src/features/requests/AdminRequestsPage.tsx apps/frontend/src/features/requests/RequestsPages.test.tsx && git commit -m "feat(frontend): gate inbox tabs and moderation by granular permissions"`

---

### Task 36: Remove Final Legacy `role` / `isAdmin` Transitional Fields

**Files:**
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/frontend/src/features/auth/types.ts`

**Interfaces:**
- Removes deprecated `MemberSchema.role`, `MemberRoleUpdateSchema` from `@zenith/shared`, and removes transitional `isAdmin?: boolean` from frontend `AuthUser`.

- [ ] **Step 1: Remove `role` from `MemberSchema` and delete `MemberRoleUpdateSchema` in `packages/shared/src/index.ts`**
- [ ] **Step 2: Remove transitional `isAdmin?: boolean` from `apps/frontend/src/features/auth/types.ts`**
- [ ] **Step 3: Verify full monorepo build, lint, and tests**
  Run: `pnpm turbo run build && pnpm turbo run lint && pnpm turbo run test`
  *(Sandbox fallback if Turborepo cannot read user `%APPDATA%\turborepo\auth.json`: `pnpm --filter @zenith/shared --filter @zenith/sso-ui --filter @zenith/backend --filter @zenith/frontend run build && pnpm --filter @zenith/shared --filter @zenith/sso-ui --filter @zenith/backend --filter @zenith/frontend run lint && pnpm --filter @zenith/sso-ui test && pnpm --filter @zenith/backend test && pnpm --filter @zenith/frontend test`)*
  Expected: All workspace packages build, lint, and pass tests with exit code `0`.
- [ ] **Step 4: Commit**
  `git add packages/shared/src/index.ts apps/frontend/src/features/auth/types.ts && git commit -m "refactor: remove final legacy role and isAdmin transitional fields"`

---

### Task 37: Sync API & Architecture Documentation + Final Verification Gate

**Files:**
- Modify: `docs/API.md`
- Modify: `AGENTS.md`

**Interfaces:**
- Documents all new RBAC endpoints (`/permissions`, `/roles`, `/members/:npm/access`, `/rbac/audit-logs`), updated auth/PII/stats contracts, removal of `PUT /api/v1/members/:npm/role`, and updated route guards in `AGENTS.md`.

- [ ] **Step 1: Update `docs/API.md`**
  Document the canonical permission catalog, new RBAC endpoints, error codes (`409` delete-in-use & duplicate slug, `403` anti-escalation & Super Admin lock), and scoped `/api/v1/admin/stats`. Remove `PUT /api/v1/members/:npm/role`.
- [ ] **Step 2: Update `AGENTS.md`**
  Refresh the `Auth & Security Boundaries` and `Directory Map` sections to reflect granular RBAC (`roles.ts`, `PermissionRoute`, `/admin/roles`, `members:read_pii`, `ADMIN_NPM_LIST` Super Admin invariants).
- [ ] **Step 3: Run final full monorepo gate**
  Run: `pnpm turbo run build && pnpm turbo run lint && pnpm turbo run test`
  *(Sandbox fallback: run the per-package `pnpm --filter` build, lint, and test commands from Task 36.)*
  Expected: Exit code `0`, all suites green.
- [ ] **Step 4: Commit**
  `git add docs/API.md AGENTS.md && git commit -m "docs: document granular RBAC API contracts and auth boundaries"`
