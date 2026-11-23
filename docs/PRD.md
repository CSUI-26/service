# PRD: Granular Role-Based Access Control (Role Builder & Per-Permission Assignment)

- **Status:** Draft (Aligned via Staff Product Engineering Review)
- **Target System:** CSUI Zenith Service (`@zenith/shared`, `@zenith/backend`, `@zenith/frontend`)
- **Primary Goal:** Replace binary `user | admin` authorization with a strict, granular RBAC system featuring a Role Builder, multi-role + direct per-member permission grants, immutable `.env` Super Admins, anti-escalation guardrails, and RBAC audit logging.

---

## 1. Problem Statement & Motivation

Today, authorization in Zenith Service is binary (`members.role = 'user' | 'admin'` plus `ADMIN_NPM_LIST` in `.env`). Every non-self administrative route uses `adminOnly()`, granting all-or-nothing access across curriculum, member PII (`dateOfBirth`), achievements, gallery, activities, and user support inboxes.

This creates three concrete risks:
1. **Over-privileged operators:** A member helping curate gallery photos or triage content requests receives full permission to delete members, edit curriculum, or read peer `dateOfBirth` PII.
2. **No least-privilege delegation:** Roles cannot be tailored to student organization divisions (e.g., Academic, Media/PR, Operations).
3. **Auth boundary gaps:** `toUser()` does not expose `isSuperAdmin` on `req.user`, and `DELETE/PUT /api/v1/members/:npm` does not currently protect `ADMIN_NPM_LIST` accounts from modification or deletion.

---

## 2. Scope

### In-Scope
- **Canonical Permission Registry (`@zenith/shared`):** Strongly typed `resource:action` permission catalog shared across backend middleware, Zod validation, and frontend UI.
- **Database Schema & Migration (`@zenith/backend`):**
  - New PostgreSQL tables: `roles`, `role_permissions`, `member_roles`, `member_permissions`, and `rbac_audit_logs`.
  - Seed an editable `"Admin"` preset role containing all operational domain permissions (excluding role/access management by default).
  - Data migration: auto-assign existing `members.role = 'admin'` rows to the seeded `"Admin"` preset role, then drop `members.role` and remove `PUT /api/v1/members/:npm/role`.
- **Hybrid Assignment Engine:** Additive union of multiple assigned roles + direct per-member permission grants.
- **Immutable `.env` Super Admin (`ADMIN_NPM_LIST`):**
  - Retains the `ADMIN_NPM_LIST` environment variable.
  - Implicit `*` (all permissions), always resolved at runtime from env.
  - Protected against deletion or access tampering by any other user.
  - Still requires the NPM to exist in `members` (`isWhitelisted = true`).
  - Expose `isSuperAdmin`, `roles`, and `permissions` consistently on `req.user` and `GET /api/v1/auth/me`.
- **Anti-Escalation Guardrails:** Delegated role/access managers can only grant, edit, or revoke roles and permissions that are a subset of their own effective permissions.
- **Strict Route Enforcement:** Replace all `adminOnly()` and `req.user.isAdmin` checks across all 9 domains, upload routes, PII serialization (`serializeMemberForViewer`), scoped `/api/v1/admin/stats`, and inbox moderation/badges.
- **Identity-Only JWT & Live / Cache-Safe Resolution:** Keep JWT minimal (no embedded permissions). `blockUnauthorized()` resolves effective permissions live from PostgreSQL (`useCache = false`, 0ms revocation delay), while `optionalAuth()` uses `memberAuthCache` (30s TTL with targeted invalidation on role/access/member mutations, bypassed automatically if `isVercelRuntime()` is true). Production deployment targets single-instance Docker Compose.
- **RBAC REST API:** CRUD for roles, permission catalog endpoint, per-member access read/update endpoint, and RBAC audit log query endpoint.
- **Admin UI (`@zenith/frontend`):**
  - Replace `AdminRoute` with permission-aware `PermissionRoute` and `useAuth` helpers (`hasPermission`, `hasAnyPermission`).
  - Scope `/admin` hub visibility and cards to domains where the user holds at least one management permission.
  - New **Role Builder** page at `/admin/roles` (role CRUD, domain-grouped permission matrix, delete-in-use guard with force-unassign, and RBAC Audit Log view).
  - **Member Access Editor** drawer/modal on `/members` to assign multiple roles and direct per-member permissions with an effective permissions preview.

### Out-of-Scope
- **Explicit Deny Rules (`DENY` overrides):** Permission resolution is strictly additive (union of roles + direct grants).
- **Row-Level / Record-Level Scoping:** E.g., scoping `courses:update` to a single `programId` or `achievements:update` to a specific year.
- **System-Wide Domain Audit Logs:** Audit logging in v1 covers RBAC changes only (role CRUD and member access assignments), not general CRUD on programs, gallery, or courses.
- **JWT Short-TTL / Refresh Token Architecture:** Existing 7-day `httpOnly` cookie session flow remains unchanged; freshness is handled server-side via DB + cache invalidation.
- **User Impersonation / "View As" Mode:** Effective permission previews are static UI indicators only.
- **Changes to `apps/website`:** The read-only Astro landing page submodule is untouched; public `GET` API contracts remain backward-compatible.

---

## 3. Data Model

### 3.1 New PostgreSQL Tables (`apps/backend/src/db/schema.ts`)

| Table | Columns & Constraints | Notes |
| --- | --- | --- |
| `roles` | `id` (`text` PK, UUID/slug-safe), `slug` (`text` UNIQUE NOT NULL), `name` (`text` NOT NULL), `description` (`text` NOT NULL DEFAULT `''`), `created_at` (`integer`), `updated_at` (`integer`) | Custom & preset roles created via Role Builder or migration seed. |
| `role_permissions` | `role_id` (`text` FK -> `roles.id` `ON DELETE CASCADE`), `permission` (`text` NOT NULL), PK `(role_id, permission)` | Stores valid canonical permission keys assigned to a role. |
| `member_roles` | `member_npm` (`text` FK -> `members.npm` `ON DELETE CASCADE`), `role_id` (`text` FK -> `roles.id` `ON DELETE RESTRICT`), `assigned_by_npm` (`text` FK -> `members.npm` `ON DELETE SET NULL`), `assigned_at` (`integer`), PK `(member_npm, role_id)` | `ON DELETE RESTRICT` enforces delete-in-use safety at the DB layer. |
| `member_permissions` | `member_npm` (`text` FK -> `members.npm` `ON DELETE CASCADE`), `permission` (`text` NOT NULL), `granted_by_npm` (`text` FK -> `members.npm` `ON DELETE SET NULL`), `granted_at` (`integer`), PK `(member_npm, permission)` | Direct per-member permission grants (additive). |
| `rbac_audit_logs` | `id` (`serial` PK), `actor_npm` (`text` FK -> `members.npm` `ON DELETE SET NULL`), `action` (`text` NOT NULL), `target_type` (`text` NOT NULL: `'role' \| 'member_access'`), `target_id` (`text` NOT NULL), `before_state` (`jsonb`), `after_state` (`jsonb`), `created_at` (`integer`) | Indexed on `(created_at DESC)` and `(target_type, target_id)`. |

### 3.2 Schema Changes to Existing Tables
- **`members`:** Drop `role` column and `idx_members_role` after migrating existing `'admin'` rows to the seeded `"Admin"` preset role.
- **`content_request_messages` / `feedback_messages`:** Retain `author_role` (`'user' | 'admin'`) for backward compatibility with existing records and schemas. Populate `'admin'` when the sender holds the corresponding inbox moderation permission (`content_requests:manage` / `feedback:manage`) or is a Super Admin; otherwise `'user'`.

---

## 4. Canonical Permission Catalog (`@zenith/shared`)

All permissions follow `resource:action`. Unknown permission strings are rejected at Zod validation boundaries (`400 Bad Request`).

| Domain | Permission Key | Grants Access To |
| --- | --- | --- |
| **Programs** | `programs:create`, `programs:update`, `programs:delete` | `POST`, `PUT`, `DELETE /api/v1/programs` |
| **Courses** | `courses:create`, `courses:update`, `courses:delete` | `POST`, `PUT`, `DELETE /api/v1/courses` |
| **Members** | `members:create`, `members:update`, `members:delete` | `POST`, `PUT`, `DELETE /api/v1/members` + `POST /api/v1/upload/avatar?npm=<other>` (`create` or `update`) |
| **Members (PII)** | `members:read_pii` | Viewing peer `dateOfBirth` via `GET /api/v1/members` and `GET /api/v1/members/:npm` |
| **Members (Access)** | `members:assign_access` | Reading & updating member roles and direct permission grants (`GET/PUT /api/v1/members/:npm/access`) |
| **Achievements** | `achievements:create`, `achievements:update`, `achievements:delete` | `POST`, `PUT`, `DELETE /api/v1/achievements` + `POST /api/v1/upload/achievement` (`create` or `update`) |
| **Gallery** | `gallery:create`, `gallery:update`, `gallery:delete` | `POST`, `PUT`, `DELETE /api/v1/gallery` + `POST /api/v1/upload/gallery` (`create` or `update`) |
| **Activities** | `activities:create`, `activities:update`, `activities:delete` | `POST`, `PUT`, `DELETE /api/v1/activities` + `POST /api/v1/upload/activity` (`create` or `update`) |
| **Content Requests** | `content_requests:read_all`, `content_requests:manage` | `read_all`: list/view all members' requests. `manage`: implies `read_all` + change status beyond `closed`, reply to closed/resolved threads, edit/delete any request/message, post with staff badge. |
| **Feedback** | `feedback:read_all`, `feedback:manage` | `read_all`: list/view all feedback threads. `manage`: implies `read_all` + status triage, reply to closed/resolved threads, moderate any thread/message, post with staff badge. |
| **RBAC / Roles** | `roles:read`, `roles:create`, `roles:update`, `roles:delete` | Viewing and managing roles in the Role Builder (`/api/v1/roles`, `/api/v1/permissions`). `members:assign_access` also allows reading the role list and permission catalog. |
| **RBAC Audit** | `rbac_audit:read` | Viewing `GET /api/v1/rbac/audit-logs`. |

> **Seeded `"Admin"` Preset Role:** Includes all operational permissions (`programs:*`, `courses:*`, `members:create`, `members:update`, `members:delete`, `members:read_pii`, `achievements:*`, `gallery:*`, `activities:*`, `content_requests:read_all`, `content_requests:manage`, `feedback:read_all`, `feedback:manage`). Excludes `roles:*`, `members:assign_access`, and `rbac_audit:read` by default so access governance starts restricted to `.env` Super Admins until explicitly delegated.

---

## 5. Auth Boundaries, Resolution & Security Invariants

### 5.1 Effective Permission Resolution
- **JWT Payload:** Identity-only (`npm`, `nama`, `email`, `kd_org`, `org`, etc.). No roles or permissions stored in the token.
- **Request Resolution (`toUser()`):**
  1. `blockUnauthorized()` always passes `useCache = false` (live DB lookup, guaranteeing immediate revocation on every protected/mutation route). `optionalAuth()` passes `useCache = !isVercelRuntime()` (30s TTL `memberAuthCache` on Docker/VPS, bypassed automatically on serverless).
  2. On live lookup or cache miss, load member existence (`isWhitelisted`), assigned roles (`member_roles` + `role_permissions`), and direct grants (`member_permissions`) in a batched query.
  3. Evaluate `isSuperAdmin = isWhitelisted && ADMIN_NPM_LIST.includes(npm)`.
  4. Compute `permissions = isSuperAdmin ? ALL_PERMISSIONS : unique([...rolePermissions, ...directPermissions])`.
  5. Attach `req.user` with `isWhitelisted`, `isSuperAdmin`, `roles: { id, slug, name }[]`, and `permissions: Permission[]`.
- **Cache Invalidation (Single-Instance Docker Compose Target):**
  - Member profile/deletion or `PUT /api/v1/members/:npm/access`: invalidate target `npm`.
  - `PUT /api/v1/roles/:id` or `DELETE /api/v1/roles/:id`: invalidate all affected member NPMs (or clear `memberAuthCache`). Because production runs on single-instance Docker Compose, invalidation is immediate across both paths.

### 5.2 Middleware Primitives
- `requirePermission(permission)` — requires `req.user.isWhitelisted` AND (`isSuperAdmin` OR `permissions.includes(permission)`).
- `requireAnyPermission(permissions[])` — requires at least one permission from the list (used for `/upload/*`, `/admin/stats`, and role catalog reads).
- All self-service endpoints (`PUT /api/v1/members/me`, own avatar upload, own content requests/feedback, `/upload/request`) remain gated solely by `blockUnauthorized()` + `requireWhitelisted()`.

### 5.3 Strict Anti-Escalation & Super Admin Guardrails
1. **Env Super Admin Immutability:**
   - No API caller can `DELETE /api/v1/members/:npm` for an NPM in `ADMIN_NPM_LIST` (`403 Forbidden`).
   - Non-Super Admins cannot modify an env Super Admin's profile via `PUT /api/v1/members/:npm` or their access via `PUT /api/v1/members/:npm/access` (`403 Forbidden`).
   - An env Super Admin can still edit their own profile via `PUT /api/v1/members/me`.
2. **Subset Rule for Role Builder (`roles:create`, `roles:update`, `roles:delete`):**
   - Non-Super Admins cannot create a role containing any permission they do not hold.
   - Non-Super Admins cannot update or delete an existing role if either the role's current permissions or the proposed new permissions contain any permission the actor does not hold (`403 Forbidden`).
3. **Subset Rule for Member Access Assignment (`members:assign_access`):**
   - Non-Super Admins can only add or remove roles whose permissions are a subset of the actor's own effective permissions.
   - Non-Super Admins can only grant or revoke direct permissions that the actor holds.
   - Non-Super Admins cannot modify access for themselves (no self-escalation) or for any target member who holds permissions the actor does not hold (`403 Forbidden`).
4. **Input Isolation:**
   - `POST /api/v1/members` and `PUT /api/v1/members/:npm` strictly reject/strip any `role` or permission fields; access assignment happens exclusively through `PUT /api/v1/members/:npm/access`.

### 5.4 Cross-Cutting Auth Boundaries
- **Member PII (`serializeMemberForViewer`):**
  - Unauthenticated / non-whitelisted: strips `email` and `dateOfBirth` (and any RBAC metadata) — preserves public landing page contract.
  - Whitelisted peer without `members:read_pii`: strips `dateOfBirth`.
  - Self (`user.npm === member.npm`) OR holder of `members:read_pii` (including Super Admin): receives `dateOfBirth`.
- **Admin Hub & Stats (`GET /api/v1/admin/stats`):**
  - Accessible if `isSuperAdmin` OR caller holds at least one management permission (`permissions.length > 0`).
  - Response returns counts only for domains where the caller holds at least one permission (e.g., `programs` count returned only if caller holds any `programs:*` permission; `openContentRequests` only if caller holds `content_requests:read_all` or `content_requests:manage`). Unpermitted fields are omitted (`undefined`).
- **Role Deletion In Use (`DELETE /api/v1/roles/:id`):**
  - Default behavior: if `member_roles` count > 0, return `409 Conflict` with `{ error, assignedMemberCount }`.
  - Explicit force delete (`DELETE /api/v1/roles/:id?force=true`): inside `db.transaction()`, unassign all `member_roles` rows for the role, delete the role, record an audit log entry, and invalidate affected members' auth cache.

---

## 6. API Contract Summary

| Method & Path | Required Permission | Behavior |
| --- | --- | --- |
| `GET /api/v1/auth/me` | Authenticated | Returns `AuthUser` with `isWhitelisted`, `isSuperAdmin`, `roles`, `permissions`. |
| `GET /api/v1/permissions` | `roles:read` OR `members:assign_access` | Returns canonical permission catalog grouped by domain with labels/descriptions. |
| `GET /api/v1/roles` | `roles:read` OR `members:assign_access` | Lists roles with their permissions and `memberCount`. |
| `GET /api/v1/roles/:id` | `roles:read` | Returns role detail, permissions, and assigned members summary. |
| `POST /api/v1/roles` | `roles:create` | Creates role + permissions (enforces anti-escalation); writes `rbac_audit_logs`. |
| `PUT /api/v1/roles/:id` | `roles:update` | Updates role metadata & permissions atomically (enforces anti-escalation); invalidates cache; writes `rbac_audit_logs`. |
| `DELETE /api/v1/roles/:id` | `roles:delete` | Blocks with `409` if assigned unless `?force=true` unassigns first; enforces anti-escalation; writes `rbac_audit_logs`. |
| `GET /api/v1/members/:npm/access` | `members:assign_access` OR `roles:read` | Returns target member's `isSuperAdmin`, `roleIds`, `directPermissions`, and `effectivePermissions`. |
| `PUT /api/v1/members/:npm/access` | `members:assign_access` | Replaces target member's `roleIds` and `directPermissions` transactionally (enforces anti-escalation + Super Admin protection); invalidates cache; writes `rbac_audit_logs`. |
| `GET /api/v1/rbac/audit-logs` | `rbac_audit:read` | Paginated audit log of role and member access mutations (`page`, `limit`, `targetType`, `actorNpm`). |

---

## 7. Frontend UX Requirements (`@zenith/frontend`)

- **Route Guards & Navigation:**
  - Replace `AdminRoute` with `PermissionRoute` (`anyOf` / `allOf`).
  - Show **Admin Hub** nav item whenever `isSuperAdmin || permissions.length > 0`.
  - Render Admin Hub cards and action buttons (Create / Edit / Delete / Upload) conditionally based on the caller's exact permissions (e.g., a member with `gallery:create` and `gallery:update` sees `/gallery` without Delete buttons).
- **Role Builder (`/admin/roles`):**
  - Guarded by `roles:read`.
  - Role list with name, slug, permission count, and assigned member count.
  - Create/Edit Role form with a domain-grouped permission matrix and per-domain toggle. Permissions outside a non-Super Admin's own grant set are disabled with an explanatory tooltip.
  - Delete flow shows assigned member count and requires explicit confirmation to force-unassign if members hold the role.
  - Secondary tab/section for **Audit Logs** (visible with `rbac_audit:read`) displaying actor, action, target, timestamp, and before/after diff.
- **Member Access Management (`/members`):**
  - Action button ("Manage Access") visible with `members:assign_access`.
  - Drawer/modal allowing multi-select of roles + toggleable direct permission grants, plus a read-only **Effective Permissions** summary distinguishing permissions inherited from roles vs. granted directly.
  - Env Super Admin members display a locked `"Super Admin (.env)"` badge with editing controls disabled for non-Super Admins.

---

## 8. Acceptance Criteria & Verification Plan

1. **Migration Integrity:** Existing `members.role = 'admin'` rows automatically receive the seeded `"Admin"` preset role; `members.role` column is removed; public `GET /api/v1/members` output remains unchanged for unauthenticated callers.
2. **Granular Enforcement:** A member with only `gallery:create` can call `POST /api/v1/gallery` and `POST /api/v1/upload/gallery`, gets `403` on `DELETE /api/v1/gallery/:id`, `POST /api/v1/achievements`, and `GET /api/v1/members/:npm` peer `dateOfBirth`.
3. **Hybrid Union:** A member with Role A (`programs:update`) + direct grant (`members:read_pii`) has both permissions and loses only the revoked one immediately after mutation.
4. **Anti-Escalation:** A delegated manager with `roles:create` + `gallery:create` gets `403` when attempting to create a role containing `members:delete` or modifying a role containing `courses:delete`.
5. **Super Admin Protection:** An NPM in `ADMIN_NPM_LIST` passes every permission check without DB role rows, cannot be deleted via `DELETE /api/v1/members/:npm`, and cannot have access modified by non-Super Admins.
6. **Delete-in-Use Safety:** `DELETE /api/v1/roles/:id` returns `409` with `assignedMemberCount` when members hold the role, and cleanly unassigns + deletes + logs when `?force=true` is passed.
7. **Auditability:** Every role create/update/delete and member access update produces a `rbac_audit_logs` record with accurate `actor_npm`, `before_state`, and `after_state`.
