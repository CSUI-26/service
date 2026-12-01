# CSUI Zenith Service REST API Reference

> **Target Audience:** AI coding agents, frontend/website clients, and backend integrators.
> **Source of Truth:** [`packages/shared/src/index.ts`](../packages/shared/src/index.ts), [`packages/shared/src/rbac.ts`](../packages/shared/src/rbac.ts), [`apps/backend/src/app.ts`](../apps/backend/src/app.ts), and [`apps/backend/src/routes/`](../apps/backend/src/routes).

---

## 1. Quick Context for AI Agents

- **Base URL:** Same-origin `/api/v1` (e.g., `https://zenith.csui.dev/api/v1` or `http://localhost:3001/api/v1`). Health endpoints live at root (`/health`, `/healthz`).
- **Response Envelopes:**
  - Single resource / action: `{ "data": <T> }`
  - Paginated list: `{ "data": <T[]>, "total": number, "page": number, "limit": number, "totalPages": number }`
  - Error: `{ "error": string }` (Rate-limit `429`: `{ "statusCode": 429, "error": "Too Many Requests", "message": string }`; Role in-use `409`: `{ "error": string, "assignedMemberCount": number }`)
- **Authentication & Authorization:**
  - `httpOnly` cookie named `token` (set by `GET /api/v1/auth/callback`) **OR** `Authorization: Bearer <jwt>` header.
  - JWT payloads store **identity only** (`username`, `nama`, `npm`, `nip`, `kd_org`, `email`, `org`). Membership (`isWhitelisted`), Super Admin status (`isSuperAdmin` from `ADMIN_NPM_LIST`), assigned `roles`, and effective `permissions` are resolved from PostgreSQL on each request.
  - **Auth Tiers:**
    1. `Public`: No token required.
    2. `OptionalAuth`: Token optional (`optionalAuth()`, uses 30s `memberAuthCache` when `!isVercelRuntime()`). Unauthenticated or non-whitelisted callers receive redacted member payloads (`email` and `dateOfBirth` stripped). Peer whitelisted callers without `members:read_pii` also have `dateOfBirth` stripped; self and callers holding `members:read_pii` (including Super Admins) receive `dateOfBirth`.
    3. `Authenticated (JWT)`: Valid JWT required (`blockUnauthorized()`, live DB lookup with `useCache = false`), returning `401` if missing/invalid, without requiring whitelist membership.
    4. `Whitelisted`: Valid JWT + `npm` exists in `members` PostgreSQL table (`401` if unauthenticated, `403` if not whitelisted). Uses `blockUnauthorized()` (`useCache = false`).
    5. `Permission(<key>)` / `AnyPermission([<keys>])`: Valid JWT + whitelisted + (`isSuperAdmin` OR effective `permissions` satisfies requirement) (`401` if unauthenticated, `403` otherwise).
- **Rate Limiting:** `100` requests per `1 minute` per IP (`429 Too Many Requests`).
- **Pagination Defaults (`parsePaging`):** `page` defaults to `1` (min `1`); `limit` defaults to `20` (clamped `1..100`).
- **Caching Rules:**
  - Public read endpoints (`programs`, `semesters`, `achievements`, `gallery`, `activities`) return `Vary: Cookie, Authorization` and:
    - Unauthenticated (`no Cookie/Authorization`): `Cache-Control: public, max-age=60, stale-while-revalidate=300`
    - Authenticated (`Cookie` or `Authorization` present): `Cache-Control: private, no-store`
  - Member, Content Request, Feedback, Admin Stats, and RBAC (`permissions`, `roles`, `members/:npm/access`, `rbac/audit-logs`) endpoints always return `Cache-Control: private, no-store`.
  - Binary media endpoint (`GET /api/v1/media/*`) returns `Cache-Control: public, max-age=31536000, immutable`.

---

## 2. Endpoint Index

| Domain | Method & Path | Auth Tier | Purpose |
| --- | --- | --- | --- |
| Health | `GET /health` | `Public` | DB row counts (`programs`, `members`) |
| Health | `GET /healthz` | `Public` | Liveness check (`"ok"`) |
| Auth | `GET /api/v1/auth/login` | `Public` | Redirect to SSO UI CAS 2.0 login |
| Auth | `GET /api/v1/auth/callback` | `Public` | Validate CAS ticket, issue identity `token` cookie & session JSON |
| Auth | `GET /api/v1/auth/me` | `Authenticated (JWT)` | Return current live-resolved `AuthUser` session |
| Auth | `POST /api/v1/auth/logout` | `Public` | Clear `token` cookie & return SSO logout URL |
| Programs | `GET /api/v1/programs` | `Public` | List all programs with nested semesters & courses |
| Programs | `GET /api/v1/programs/:id` | `Public` | Get single program by ID |
| Programs | `GET /api/v1/semesters` | `Public` | List semesters (`?program=<id>` optional) |
| Programs | `POST /api/v1/programs` | `Permission('programs:create')` | Create program |
| Programs | `PUT /api/v1/programs/:id` | `Permission('programs:update')` | Update program |
| Programs | `DELETE /api/v1/programs/:id` | `Permission('programs:delete')` | Delete program (`409` if members exist) |
| Courses | `GET /api/v1/courses` | `Public` | Search & paginate courses |
| Courses | `POST /api/v1/courses` | `Permission('courses:create')` | Create course inside program/semester |
| Courses | `PUT /api/v1/courses/:id` | `Permission('courses:update')` | Update or relocate course |
| Courses | `DELETE /api/v1/courses/:id` | `Permission('courses:delete')` | Delete course & prune empty semester |
| Members | `GET /api/v1/members` | `OptionalAuth` | Search & paginate members (`email` for whitelisted; `dateOfBirth` for self or `members:read_pii`) |
| Members | `GET /api/v1/members/:npm` | `OptionalAuth` | Get member by 10-digit NPM (PII-redacted by viewer permissions) |
| Members | `PUT /api/v1/members/me` | `Whitelisted` | Self-service profile update (`npm` locked) |
| Members | `POST /api/v1/members` | `Permission('members:create')` | Create member |
| Members | `PUT /api/v1/members/:npm` | `Permission('members:update')` | Update member (`403` on Super Admin target unless caller is Super Admin) |
| Members | `DELETE /api/v1/members/:npm` | `Permission('members:delete')` | Delete member (`403` on Super Admin target) |
| Achievements | `GET /api/v1/achievements` | `Public` | List/filter achievements or `?format=grouped` |
| Achievements | `GET /api/v1/achievements/:id` | `Public` | Get achievement by slug ID |
| Achievements | `POST /api/v1/achievements` | `Permission('achievements:create')` | Create achievement |
| Achievements | `PUT /api/v1/achievements/:id` | `Permission('achievements:update')` | Update achievement |
| Achievements | `DELETE /api/v1/achievements/:id` | `Permission('achievements:delete')` | Delete achievement |
| Gallery | `GET /api/v1/gallery` | `Public` | List/filter gallery items or `?format=grouped` |
| Gallery | `GET /api/v1/gallery/:id` | `Public` | Get gallery item by slug ID |
| Gallery | `POST /api/v1/gallery` | `Permission('gallery:create')` | Create gallery item |
| Gallery | `PUT /api/v1/gallery/:id` | `Permission('gallery:update')` | Update gallery item |
| Gallery | `DELETE /api/v1/gallery/:id` | `Permission('gallery:delete')` | Delete gallery item |
| Activities | `GET /api/v1/activities` | `Public` | List/search activities |
| Activities | `GET /api/v1/activities/:id` | `Public` | Get activity by slug ID |
| Activities | `POST /api/v1/activities` | `Permission('activities:create')` | Create activity |
| Activities | `PUT /api/v1/activities/:id` | `Permission('activities:update')` | Update activity |
| Activities | `DELETE /api/v1/activities/:id` | `Permission('activities:delete')` | Delete activity |
| Content Requests | `GET /api/v1/content-requests` | `Whitelisted` | List/search threads (`scope=mine` or all with `content_requests:read_all` / `content_requests:manage`) |
| Content Requests | `POST /api/v1/content-requests` | `Whitelisted` | Create a content request thread |
| Content Requests | `GET /api/v1/content-requests/:id` | `Whitelisted` | Get thread detail + messages (owner or `content_requests:read_all` / `content_requests:manage`) |
| Content Requests | `PUT /api/v1/content-requests/:id` | `Whitelisted` | Update thread (non-managers may only set `status: "closed"`) |
| Content Requests | `DELETE /api/v1/content-requests/:id` | `Whitelisted` | Delete thread (owner or `content_requests:manage`) |
| Content Requests | `POST /api/v1/content-requests/:id/messages` | `Whitelisted` | Post reply message on a thread |
| Content Requests | `PUT /api/v1/content-requests/:id/messages/:messageId` | `Whitelisted` | Edit reply message (author or `content_requests:manage`) |
| Content Requests | `DELETE /api/v1/content-requests/:id/messages/:messageId` | `Whitelisted` | Delete reply message (author or `content_requests:manage`) |
| Feedback | `GET /api/v1/feedback` | `Whitelisted` | List/search threads (`scope=mine` or all with `feedback:read_all` / `feedback:manage`) |
| Feedback | `POST /api/v1/feedback` | `Whitelisted` | Create a feedback/help thread |
| Feedback | `GET /api/v1/feedback/:id` | `Whitelisted` | Get thread detail + messages (owner or `feedback:read_all` / `feedback:manage`) |
| Feedback | `PUT /api/v1/feedback/:id` | `Whitelisted` | Update thread (non-managers may only set `status: "closed"`) |
| Feedback | `DELETE /api/v1/feedback/:id` | `Whitelisted` | Delete thread (owner or `feedback:manage`) |
| Feedback | `POST /api/v1/feedback/:id/messages` | `Whitelisted` | Post reply message on a feedback thread |
| Feedback | `PUT /api/v1/feedback/:id/messages/:messageId` | `Whitelisted` | Edit feedback reply (author or `feedback:manage`) |
| Feedback | `DELETE /api/v1/feedback/:id/messages/:messageId` | `Whitelisted` | Delete feedback reply (author or `feedback:manage`) |
| Admin Stats | `GET /api/v1/admin/stats` | `AnyPermission(PERMISSIONS)` | Aggregated counts scoped to caller permissions |
| Media | `POST /api/v1/upload/avatar` | `Whitelisted` | Upload member avatar (`?npm=` override requires `members:create` or `members:update`) |
| Media | `POST /api/v1/upload/achievement` | `AnyPermission(['achievements:create', 'achievements:update'])` | Upload achievement banner (`?id=<slug>`) |
| Media | `POST /api/v1/upload/gallery` | `AnyPermission(['gallery:create', 'gallery:update'])` | Upload gallery image (`?id=<slug>`) |
| Media | `POST /api/v1/upload/activity` | `AnyPermission(['activities:create', 'activities:update'])` | Upload activity image (`?id=<slug>`) |
| Media | `POST /api/v1/upload/request` | `Whitelisted` | Upload attachment image for requests or feedback |
| Media | `GET /api/v1/media/*` | `Public` | Stream stored S3 object |
| RBAC | `GET /api/v1/permissions` | `AnyPermission(['roles:read', 'members:assign_access'])` | Return canonical permission catalog grouped by domain |
| RBAC | `GET /api/v1/roles` | `AnyPermission(['roles:read', 'members:assign_access'])` | List all roles with permissions and member counts |
| RBAC | `GET /api/v1/roles/:id` | `Permission('roles:read')` | Get single role detail with assigned members |
| RBAC | `POST /api/v1/roles` | `Permission('roles:create')` | Create role (anti-escalation subset check) |
| RBAC | `PUT /api/v1/roles/:id` | `Permission('roles:update')` | Update role (anti-escalation subset check) |
| RBAC | `DELETE /api/v1/roles/:id` | `Permission('roles:delete')` | Delete role (`409` if assigned unless `?force=true`) |
| RBAC | `GET /api/v1/members/:npm/access` | `AnyPermission(['members:assign_access', 'roles:read'])` | Get member's assigned role IDs, direct & effective permissions |
| RBAC | `PUT /api/v1/members/:npm/access` | `Permission('members:assign_access')` | Replace member's assigned roles and direct permissions |
| RBAC | `GET /api/v1/rbac/audit-logs` | `Permission('rbac_audit:read')` | Paginated RBAC role and member access audit log |

---

## 3. Shared Data Contracts (`@zenith/shared`)

### `ImageConfig` & `ImageField`
```ts
type ImageConfig = {
  x: number;        // Horizontal focal point percentage (0..100)
  y: number;        // Vertical focal point percentage (0..100)
  zoom: number;     // Scale factor (e.g., 1..3)
  rotate?: number;  // Degrees (0..360)
  aspect: string;   // Aspect ratio string, e.g. "1:1", "4:3", "4:7", "16:9"
};

type ImageField = {
  url: string;      // Must start with http://, https://, or / (or "" when optional)
  config?: ImageConfig;
};
```

### Canonical `Permission` Catalog (29 Keys)
Defined in `packages/shared/src/rbac.ts` (`PERMISSIONS`, `PERMISSION_CATALOG`, `ADMIN_PRESET_PERMISSIONS`):

| Domain | Permission Keys |
| --- | --- |
| `programs` | `programs:create`, `programs:update`, `programs:delete` |
| `courses` | `courses:create`, `courses:update`, `courses:delete` |
| `members` | `members:create`, `members:update`, `members:delete`, `members:read_pii`, `members:assign_access` |
| `achievements` | `achievements:create`, `achievements:update`, `achievements:delete` |
| `gallery` | `gallery:create`, `gallery:update`, `gallery:delete` |
| `activities` | `activities:create`, `activities:update`, `activities:delete` |
| `content_requests` | `content_requests:read_all`, `content_requests:manage` |
| `feedback` | `feedback:read_all`, `feedback:manage` |
| `roles` | `roles:read`, `roles:create`, `roles:update`, `roles:delete` |
| `rbac_audit` | `rbac_audit:read` |

- **Governance vs. Operational:** `ADMIN_PRESET_PERMISSIONS` includes the **23** operational permissions and excludes the **6** governance permissions (`members:assign_access`, `roles:read`, `roles:create`, `roles:update`, `roles:delete`, `rbac_audit:read`).
- **Super Admins (`ADMIN_NPM_LIST`):** Whitelisted members whose NPM appears in `ADMIN_NPM_LIST` have `isSuperAdmin: true` and implicitly receive all **29** canonical permissions via `computeEffectivePermissions()`.

### `AuthUser` & `AuthRoleSummary`
```ts
type AuthRoleSummary = {
  id: string;
  slug: string;
  name: string;
};

type AuthUser = {
  nama: string;
  npm?: string;
  nip?: string;
  email?: string;
  kd_org?: string;
  org?: {
    faculty: string;
    studyProgram: string;
    programType: string;
  };
  isWhitelisted: boolean;
  isSuperAdmin: boolean;
  roles: AuthRoleSummary[];
  permissions: Permission[];
};
```

---

## 4. Health & Authentication

### `GET /health`
- **Auth:** `Public`
- **Response `200`:** `{ "status": "ok", "programs": number, "members": number }`

### `GET /healthz`
- **Auth:** `Public`
- **Response `200`:** `"ok"`

### `GET /api/v1/auth/login`
- **Auth:** `Public`
- **Response `302`:** Redirects to SSO UI CAS 2.0 login URL with resolved `service` callback URL.

### `GET /api/v1/auth/callback`
- **Auth:** `Public`
- **Query Params:** `ticket` (required, string)
- **Behavior:** Deduplicates in-flight/cached CAS ticket validation (60s TTL), queries `getMemberAccessSnapshot(npm)` in PostgreSQL, derives `isSuperAdmin` from `isWhitelisted && ADMIN_NPM_LIST.includes(npm)`, computes effective `permissions`, signs an **identity-only** JWT (`{ username, nama, npm, nip, kd_org, email, org }`), and sets `httpOnly` cookie `token` (`maxAge: 7d`, `sameSite: 'lax'`, `secure: NODE_ENV === 'production'`).
- **Responses:**
  - `200 OK`: `{ "data": { "success": true, "redirect": "/", "user": AuthUser } }`
  - `400 Bad Request`: `{ "error": "Missing ticket" }`
  - `401 Unauthorized`: `{ "error": "Authentication failed" }`
  - `403 Forbidden`: `{ "error": "NPM not registered", "redirect": "/access-denied", "data": { "redirect": "/access-denied", "user": AuthUser } }`

### `GET /api/v1/auth/me`
- **Auth:** `Authenticated (JWT)` (live DB resolution via `blockUnauthorized()`)
- **Headers:** `Cache-Control: no-store, no-cache, must-revalidate`
- **Response `200`:** `{ "data": AuthUser }`
- **Response `401`:** `{ "error": "Unauthorized" | "Invalid token" }`

### `POST /api/v1/auth/logout`
- **Auth:** `Public`
- **Behavior:** Clears `token` cookie.
- **Response `200`:** `{ "data": { "logoutUrl": string } }`

---

## 5. Study Programs & Semesters

### `Program` DTO
```ts
type Program = {
  id: string;
  name: string;
  slug: string;
  description: string;
  careers: string[];
  courseMapUrl: string;
  driveUrl: string;
  semesters: Array<{
    semester: number | string;
    courses: Course[];
  }>;
};
```

### Endpoints
- **`GET /api/v1/programs`** (`Public`, 60s TTL cached): Returns `{ "data": Program[] }`.
- **`GET /api/v1/programs/:id`** (`Public`, 60s TTL cached): Returns `{ "data": Program }` or `404` `{ "error": "Program not found" }`.
- **`GET /api/v1/semesters`** (`Public`, 60s TTL cached): Optional query `?program=<programId>`. Returns `{ "data": SemesterWithProgram[] }`.
- **`POST /api/v1/programs`** (`Permission('programs:create')`): Body `ProgramCreateSchema` (`semesters` optional, defaults `[]`). Returns `201` `{ "data": Program }` or `409` `{ "error": "Program exists" }`.
- **`PUT /api/v1/programs/:id`** (`Permission('programs:update')`): Body `ProgramUpdateSchema` (`ProgramSchema.partial().omit({ id: true })`). Returns `200` `{ "data": Program }` or `404`.
- **`DELETE /api/v1/programs/:id`** (`Permission('programs:delete')`): Returns `200` `{ "data": { "id": string } }`, `404` if missing, or `409` `{ "error": "Program has members" }` if members reference the program.

---

## 6. Courses

### `Course` DTO
```ts
type Course = {
  id?: number;
  name: string;
  code?: string;
  sks: number;              // Integer 1..6
  category?: string;        // e.g. "Wajib Fakultas", "Wajib Prodi", "Pilihan"
  track?: string;           // Elective cluster / discipline track
  description?: string;
  prerequisites?: string[];
  unlocks?: string[];       // Courses unlocked by this course
  materialUrl?: string;     // Valid URL or ""
};
```

### Endpoints
- **`GET /api/v1/courses`** (`Public`):
  - **Query Params:** `search`, `sks` (number), `program` (programId), `semester`, `page`, `limit`.
  - **Response `200`:** Paginated `{ "data": CourseRow[], "total", "page", "limit", "totalPages" }`.
- **`POST /api/v1/courses`** (`Permission('courses:create')`):
  - **Body:** `{ "programId": string, "semester": number | string, "course": Course }`
  - **Responses:** `201` `{ "data": CourseRow }`, `404` `{ "error": "Program not found" }`.
- **`PUT /api/v1/courses/:id`** (`Permission('courses:update')`):
  - **Body:** `CourseUpdateSchema` (`CourseSchema.partial()` + optional `programId`, `semester`). Relocating `programId`/`semester` runs inside a transaction and prunes emptied `semesters`.
  - **Responses:** `200` `{ "data": CourseRow }`, `404`.
- **`DELETE /api/v1/courses/:id`** (`Permission('courses:delete')`):
  - **Behavior:** Deletes course inside a transaction and prunes empty parent semester.
  - **Responses:** `200` `{ "data": CourseRow }`, `404`.

---

## 7. Members

### `Member` DTO
```ts
type Member = {
  npm: string;                 // 10 digits (/^\d{10}$/)
  email: string;               // Stripped for unauthenticated/non-whitelisted viewers
  name: string;
  nama_panggilan: string;
  major?: string;
  programId?: string;
  dateOfBirth?: string | null; // YYYY-MM-DD (not in future); exposed only to self and callers with members:read_pii
  instagram: string;
  line: string;
  github: string;
  linkedin: string;
  deskripsi: string;
  niche: string;
  quotes: string;
  foto: ImageField;
};
```

### Endpoints
- **`GET /api/v1/members`** (`OptionalAuth`):
  - **Query Params:** `search`, `major`, `niche`, `program`, `page`, `limit`.
  - **Response `200`:** Paginated `{ "data": Member[], "total", "page", "limit", "totalPages" }`. `email` is omitted unless the caller has a valid whitelisted session; `dateOfBirth` is omitted unless the record belongs to the caller or the caller holds `members:read_pii` (or is a Super Admin).
- **`GET /api/v1/members/:npm`** (`OptionalAuth`):
  - **Response `200`:** `{ "data": Member }` (PII-filtered by viewer auth and `members:read_pii`) or `404`.
- **`PUT /api/v1/members/me`** (`Whitelisted`):
  - **Body:** `MemberUpdateSchema` (`MemberSchema.partial().omit({ npm: true })`; `npm` locked at validation boundary). Omitting `dateOfBirth` preserves the stored value; passing `null` clears it. Invalidates `memberAuthCache`.
  - **Responses:** `200` `{ "data": Member }`, `404`, `409` `{ "error": "Email already in use" }`.
- **`POST /api/v1/members`** (`Permission('members:create')`):
  - **Body:** `MemberCreateSchema`. Returns `201` `{ "data": Member }` or `409` `{ "error": "Member exists" }`.
- **`PUT /api/v1/members/:npm`** (`Permission('members:update')`):
  - **Body:** `MemberUpdateSchema`. Invalidates `memberAuthCache` on update.
  - **Responses:** `200` `{ "data": Member }`, `403` `{ "error": "Forbidden: cannot modify superadmin member" }` when target is in `ADMIN_NPM_LIST` and caller is not Super Admin, `404`, or `409` on duplicate email.
- **`DELETE /api/v1/members/:npm`** (`Permission('members:delete')`):
  - **Responses:** `200` `{ "data": { "npm": string } }`, `403` `{ "error": "Forbidden: superadmin cannot be deleted" }` when target is in `ADMIN_NPM_LIST`, or `404`.

---

## 8. Achievements

### `Achievement` DTO
```ts
type Achievement = {
  id: string;
  title: string;
  award: string;
  year: number;          // 1990..2100
  isFeatured: boolean;   // If true, award, image.url, teamName, members (>=1), description are required
  image: ImageField;
  teamName: string;
  members: string[];
  description: string;
  showOverlay: boolean;
  position: number;
};
```

### Endpoints
- **`GET /api/v1/achievements`** (`Public`):
  - **Mode 1 (`?format=grouped`):** 60s TTL cached. Returns `{ "data": { "latestAchievements": LatestAchievement[], "yearlyAchievementsByYear": YearGroup[] } }`.
  - **Mode 2 (default):** Query `search`, `year`, `featured` (`'true' | 'false'`), `page`, `limit`. Returns paginated `{ "data": Achievement[], "total", "page", "limit", "totalPages" }`.
- **`GET /api/v1/achievements/:id`** (`Public`): Returns `{ "data": Achievement }` or `404`.
- **`POST /api/v1/achievements`** (`Permission('achievements:create')`): Body `AchievementCreateSchema`. Returns `201` `{ "data": Achievement }` or `409` `{ "error": "Achievement exists" }`.
- **`PUT /api/v1/achievements/:id`** (`Permission('achievements:update')`): Body `AchievementUpdateSchema` (validates featured requirements when merged `isFeatured` is `true`). Returns `200` `{ "data": Achievement }` or `404`.
- **`DELETE /api/v1/achievements/:id`** (`Permission('achievements:delete')`): Returns `200` `{ "data": { "id": string } }` or `404`.

---

## 9. Gallery

### `GalleryItem` DTO
```ts
type GalleryCategory = 'photo' | 'hero' | 'highlight';

type GalleryItem = {
  id: string;          // Unique slug, e.g. "foto-angkatan-1", "racoon-1"
  title: string;
  alt: string;
  category: GalleryCategory;
  isFeatured: boolean; // Marks wide featured banner on /gallery
  image: ImageField;   // image.url is required (non-empty)
  position: number;    // Non-negative integer sort order
};
```

### Endpoints
- **`GET /api/v1/gallery`** (`Public`):
  - **Mode 1 (`?format=grouped`):** 60s TTL cached. Returns:
    ```json
    {
      "data": {
        "photos": [],
        "heroes": [],
        "highlights": [],
        "featuredPhoto": null
      }
    }
    ```
    `featuredPhoto` resolves to the first `photo` with `isFeatured: true` (`position ASC, id ASC`), falling back to the last `photo` item if none is marked featured.
  - **Mode 2 (default):** Query `search`, `category` (`photo | hero | highlight`), `featured` (`true | false`), `page`, `limit`. Returns paginated `{ "data": GalleryItem[], "total", "page", "limit", "totalPages" }`.
- **`GET /api/v1/gallery/:id`** (`Public`): Returns `{ "data": GalleryItem }` or `404` `{ "error": "Gallery item not found" }`.
- **`POST /api/v1/gallery`** (`Permission('gallery:create')`): Body `GalleryItemCreateSchema`. Returns `201` `{ "data": GalleryItem }` or `409` `{ "error": "Gallery item exists" }`.
- **`PUT /api/v1/gallery/:id`** (`Permission('gallery:update')`): Body `GalleryItemUpdateSchema`. Returns `200` `{ "data": GalleryItem }` or `404`.
- **`DELETE /api/v1/gallery/:id`** (`Permission('gallery:delete')`): Returns `200` `{ "data": { "id": string } }` or `404`.

---

## 10. Activities

### `Activity` DTO
```ts
type Activity = {
  id: string;          // Unique slug, e.g. "ddp0", "psaf"
  title: string;
  date: string;        // Optional display date label, e.g. "11-13 Agustus 2026" ("" when unset)
  description: string;
  image: ImageField;   // image.url is required (non-empty)
  position: number;    // Non-negative integer sort order
};
```

### Endpoints
- **`GET /api/v1/activities`** (`Public`):
  - **Query Params:** `search`, `page`, `limit`. Unfiltered requests without `page`/`limit` use a 60s TTL cache.
  - **Response `200`:** Paginated `{ "data": Activity[], "total", "page", "limit", "totalPages" }`.
- **`GET /api/v1/activities/:id`** (`Public`): Returns `{ "data": Activity }` or `404` `{ "error": "Activity not found" }`.
- **`POST /api/v1/activities`** (`Permission('activities:create')`): Body `ActivityCreateSchema`. Returns `201` `{ "data": Activity }` or `409` `{ "error": "Activity exists" }`.
- **`PUT /api/v1/activities/:id`** (`Permission('activities:update')`): Body `ActivityUpdateSchema`. Returns `200` `{ "data": Activity }` or `404`.
- **`DELETE /api/v1/activities/:id`** (`Permission('activities:delete')`): Returns `200` `{ "data": { "id": string } }` or `404`.

---

## 11. Media Upload & Serving

All upload endpoints accept `multipart/form-data` with a single `file` field (`max fileSize: 2,621,440` bytes / 2.5 MB) and validate image magic bytes (`WebP`, `PNG`, `JPEG`; returns `415` on invalid/spoofed payloads).

### Upload Endpoints
- **`POST /api/v1/upload/avatar`** (`Whitelisted`)
  - Optional query `?npm=<10-digit-npm>` (uploading for another member requires `members:create` or `members:update`; `403` otherwise).
  - Storage key: `members/<uuid>.<ext>`
- **`POST /api/v1/upload/achievement`** (`AnyPermission(['achievements:create', 'achievements:update'])`)
  - Optional query `?id=<slug>` or `?slug=<slug>` (defaults to `banner`).
  - Storage key: `achievements/<safeId>-<uuid>.<ext>`
- **`POST /api/v1/upload/gallery`** (`AnyPermission(['gallery:create', 'gallery:update'])`)
  - Optional query `?id=<slug>` (defaults to `gallery`).
  - Storage key: `gallery/<safeId>-<timestamp>.<ext>`
- **`POST /api/v1/upload/activity`** (`AnyPermission(['activities:create', 'activities:update'])`)
  - Optional query `?id=<slug>` (defaults to `activity`).
  - Storage key: `activities/<safeId>-<timestamp>.<ext>`
- **`POST /api/v1/upload/request`** (`Whitelisted`)
  - Uploads an image attachment for content requests or feedback threads/replies.
  - Storage key: `requests/<callerNpm>-<uuid>.<ext>`

### Upload Response `200`
```json
{
  "data": {
    "url": "/api/v1/media/gallery/foto-angkatan-1-1795200000000.webp",
    "key": "gallery/foto-angkatan-1-1795200000000.webp",
    "width": 1600,
    "height": 1200,
    "mime": "image/webp",
    "size": 142310
  }
}
```

### `GET /api/v1/media/*`
- **Auth:** `Public`
- **Behavior:** Streams the object from S3 (SeaweedFS / AWS S3 / local fallback). Rejects path traversal (`..`) or invalid characters with `400` `{ "error": "Invalid media key" }`.
- **Headers:** `Content-Type: <obj.contentType>`, `Cache-Control: public, max-age=31536000, immutable`.

---

## 12. Content Requests

### DTOs
```ts
type RequestStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
type ContentRequestType = 'achievement' | 'gallery' | 'activity' | 'other';

type ContentRequestSummary = {
  id: number;
  authorNpm: string;
  author?: { npm: string; name: string; nama_panggilan: string; foto?: ImageField };
  contentType: ContentRequestType;
  title: string;
  description: string;
  status: RequestStatus;
  image?: ImageField | null;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
};

type ContentRequestMessage = {
  id: number;
  requestId: number;
  authorNpm: string;
  authorRole: 'user' | 'admin'; // 'admin' when sender holds content_requests:manage
  author?: { npm: string; name: string; nama_panggilan: string; foto?: ImageField };
  body: string;
  image?: ImageField | null;
  createdAt: number;
  updatedAt: number;
};

type ContentRequestDetail = ContentRequestSummary & {
  messages: ContentRequestMessage[];
};
```

### Endpoints
All endpoints require `Whitelisted` auth and return `Cache-Control: private, no-store`.
- **`GET /api/v1/content-requests`**:
  - **Query Params:** `contentType`, `status`, `search`, `scope` (`'mine'` forces owner filter even for readers/managers), `page`, `limit`.
  - **Response `200`:** Paginated `ContentRequestSummary[]`. Callers without `content_requests:read_all` or `content_requests:manage` only see their own threads.
- **`POST /api/v1/content-requests`**:
  - **Body:** `ContentRequestCreateSchema` (`{ contentType?, title, description, image? }`). Returns `201` `{ "data": ContentRequestDetail }`.
- **`GET /api/v1/content-requests/:id`**:
  - **Response `200`:** `{ "data": ContentRequestDetail }` (owner or caller with `content_requests:read_all` / `content_requests:manage`; `403` otherwise).
- **`PUT /api/v1/content-requests/:id`**:
  - **Body:** `ContentRequestUpdateSchema` (`{ contentType?, title?, description?, status?, image? }`). Callers without `content_requests:manage` may only update their own thread and may only change `status` to `'closed'` (`403` otherwise).
- **`DELETE /api/v1/content-requests/:id`**:
  - **Response `200`:** `{ "data": { "id": number } }` (owner or `content_requests:manage`).
- **`POST /api/v1/content-requests/:id/messages`**:
  - **Body:** `{ body: string, image?: ImageField | null }`. Returns `201` `{ "data": ContentRequestMessage }` (`authorRole: 'admin'` when caller holds `content_requests:manage`). Non-managers may only reply to their own thread and receive `400` if thread `status` is `'resolved'` or `'closed'`.
- **`PUT /api/v1/content-requests/:id/messages/:messageId`**:
  - **Body:** `{ body?: string, image?: ImageField | null }` (at least one required). Author or `content_requests:manage` only.
- **`DELETE /api/v1/content-requests/:id/messages/:messageId`**:
  - **Response `200`:** `{ "data": { "id": number } }`. Author or `content_requests:manage` only.

---

## 13. Feedback & Help Threads

### DTOs
```ts
type FeedbackCategory = 'feedback' | 'help' | 'other';

type FeedbackThreadSummary = {
  id: number;
  authorNpm: string;
  author?: { npm: string; name: string; nama_panggilan: string; foto?: ImageField };
  category: FeedbackCategory;
  title: string;
  description: string;
  status: RequestStatus;
  image?: ImageField | null;
  externalUrl?: string | null;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
};

type FeedbackMessage = {
  id: number;
  threadId: number;
  authorNpm: string;
  authorRole: 'user' | 'admin'; // 'admin' when sender holds feedback:manage
  author?: { npm: string; name: string; nama_panggilan: string; foto?: ImageField };
  body: string;
  image?: ImageField | null;
  createdAt: number;
  updatedAt: number;
};

type FeedbackThreadDetail = FeedbackThreadSummary & {
  messages: FeedbackMessage[];
};
```

### Endpoints
All endpoints require `Whitelisted` auth and return `Cache-Control: private, no-store`.
- **`GET /api/v1/feedback`**:
  - **Query Params:** `category`, `status`, `search`, `scope` (`'mine'` forces owner filter), `page`, `limit`.
  - **Response `200`:** Paginated `FeedbackThreadSummary[]`. Callers without `feedback:read_all` or `feedback:manage` only see their own threads.
- **`POST /api/v1/feedback`**:
  - **Body:** `FeedbackThreadCreateSchema` (`{ category?, title, description, image?, externalUrl? }`). Returns `201` `{ "data": FeedbackThreadDetail }`.
- **`GET /api/v1/feedback/:id`**:
  - **Response `200`:** `{ "data": FeedbackThreadDetail }` (owner or caller with `feedback:read_all` / `feedback:manage`; `403` otherwise).
- **`PUT /api/v1/feedback/:id`**:
  - **Body:** `FeedbackThreadUpdateSchema`. Callers without `feedback:manage` may only update their own thread and may only change `status` to `'closed'` (`403` otherwise).
- **`DELETE /api/v1/feedback/:id`**:
  - **Response `200`:** `{ "data": { "id": number } }` (owner or `feedback:manage`).
- **`POST /api/v1/feedback/:id/messages`**:
  - **Body:** `{ body: string, image?: ImageField | null }`. Returns `201` `{ "data": FeedbackMessage }` (`authorRole: 'admin'` when caller holds `feedback:manage`). Non-managers may only reply to their own thread and receive `400` if thread `status` is `'resolved'` or `'closed'`.
- **`PUT /api/v1/feedback/:id/messages/:messageId`**:
  - **Body:** `{ body?: string, image?: ImageField | null }`. Author or `feedback:manage` only.
- **`DELETE /api/v1/feedback/:id/messages/:messageId`**:
  - **Response `200`:** `{ "data": { "id": number } }`. Author or `feedback:manage` only.

---

## 14. Admin Stats

### `GET /api/v1/admin/stats`
- **Auth:** `AnyPermission(PERMISSIONS)` (any whitelisted member holding at least one canonical permission or Super Admin)
- **Headers:** `Cache-Control: private, no-store`
- **Behavior:** Queries only the stat domains for which the caller holds at least one matching permission. Callers holding only governance permissions (`roles:*`, `rbac_audit:read`) receive `{ "data": {} }`.

| Response Field | Required Caller Permissions (any of) |
| --- | --- |
| `programs` | `programs:create`, `programs:update`, `programs:delete` |
| `courses` | `courses:create`, `courses:update`, `courses:delete` |
| `members` | `members:create`, `members:update`, `members:delete`, `members:read_pii`, `members:assign_access` |
| `achievements` | `achievements:create`, `achievements:update`, `achievements:delete` |
| `galleryItems` | `gallery:create`, `gallery:update`, `gallery:delete` |
| `activities` | `activities:create`, `activities:update`, `activities:delete` |
| `openContentRequests` | `content_requests:read_all`, `content_requests:manage` |
| `openFeedbackThreads` | `feedback:read_all`, `feedback:manage` |

- **Response `200`** (when caller holds permissions across all 8 domains):
  ```json
  {
    "data": {
      "programs": 4,
      "courses": 64,
      "members": 546,
      "achievements": 12,
      "galleryItems": 18,
      "activities": 5,
      "openContentRequests": 3,
      "openFeedbackThreads": 2
    }
  }
  ```

---

## 15. Roles, Member Access & RBAC Audit Logs

All RBAC endpoints return `Cache-Control: private, no-store`.

### DTOs
```ts
type RoleAssignedMember = {
  npm: string;
  name: string;
  nama_panggilan: string;
  major?: string;
  isSuperAdmin?: boolean;
  assignedAt?: number;
  assignedBy?: {
    npm: string;
    name: string;
  } | null;
};

type RbacTrackedMember = {
  npm: string;
  name: string;
  nama_panggilan: string;
  major: string;
  isSuperAdmin: boolean;
  roles: AuthRoleSummary[];
  directPermissions: Permission[];
  effectivePermissionCount: number;
};

type RoleSummary = {
  id: string;
  slug: string;           // /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  name: string;           // 1..80 chars
  description: string;    // 0..300 chars
  permissions: Permission[];
  memberCount: number;
  createdAt: number;
  updatedAt: number;
};

type RoleDetail = RoleSummary & {
  members: RoleAssignedMember[];
};

type MemberAccess = {
  npm: string;
  isSuperAdmin: boolean;
  roleIds: string[];
  directPermissions: Permission[];
  effectivePermissions: Permission[];
};

type RbacAuditLog = {
  id: number;
  actorNpm: string | null;
  actor?: RoleAssignedMember;
  action: string;         // e.g. "role.created", "role.updated", "role.deleted", "member_access.updated"
  targetType: 'role' | 'member_access';
  targetId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  createdAt: number;
};
```

### Endpoints

#### `GET /api/v1/permissions`
- **Auth:** `AnyPermission(['roles:read', 'members:assign_access'])`
- **Response `200`:** `{ "data": PERMISSION_CATALOG }` (10 domain groups containing all 29 canonical permissions).

#### `GET /api/v1/roles`
- **Auth:** `AnyPermission(['roles:read', 'members:assign_access'])`
- **Response `200`:** `{ "data": RoleSummary[] }`

#### `GET /api/v1/roles/:id`
- **Auth:** `Permission('roles:read')`
- **Responses:** `200` `{ "data": RoleDetail }`, `404` `{ "error": "Role not found" }`.

#### `POST /api/v1/roles`
- **Auth:** `Permission('roles:create')`
- **Body:** `RoleCreateSchema` (`{ slug, name, description?, permissions }`)
- **Anti-Escalation:** Non-Super Admins must hold every permission in `body.permissions`; otherwise returns `403`.
- **Responses:**
  - `201 Created`: `{ "data": RoleDetail }` (records `role.created` audit log)
  - `403 Forbidden`: `{ "error": "Forbidden: cannot create a role with permissions you do not hold" }`
  - `409 Conflict`: `{ "error": "Role slug already exists" }`

#### `PUT /api/v1/roles/:id`
- **Auth:** `Permission('roles:update')`
- **Body:** `RoleUpdateSchema` (`{ slug?, name?, description?, permissions? }`)
- **Anti-Escalation:** Non-Super Admins must hold both the role's existing `permissions` and any proposed `body.permissions`; otherwise returns `403`.
- **Behavior:** Updates role and `role_permissions` atomically, records `role.updated` audit log, and invalidates `memberAuthCache` for all assigned members.
- **Responses:**
  - `200 OK`: `{ "data": RoleDetail }`
  - `403 Forbidden`: `{ "error": "Forbidden: cannot modify a role with permissions you do not hold" | "Forbidden: cannot assign permissions you do not hold" }`
  - `404 Not Found`: `{ "error": "Role not found" }`
  - `409 Conflict`: `{ "error": "Role slug already exists" }`

#### `DELETE /api/v1/roles/:id`
- **Auth:** `Permission('roles:delete')`
- **Query Params:** `force` (`'true'` unassigns all members from the role before deleting)
- **Anti-Escalation:** Non-Super Admins must hold all permissions on the target role; otherwise returns `403`.
- **Responses:**
  - `200 OK`: `{ "data": { "id": string } }` (records `role.deleted` audit log and invalidates `memberAuthCache` for affected members)
  - `403 Forbidden`: `{ "error": "Forbidden: cannot delete a role with permissions you do not hold" }`
  - `404 Not Found`: `{ "error": "Role not found" }`
  - `409 Conflict`: `{ "error": "Role is currently assigned to members", "assignedMemberCount": number }` (when assigned and `force !== 'true'`)

#### `GET /api/v1/members/:npm/access`
- **Auth:** `AnyPermission(['members:assign_access', 'roles:read'])`
- **Responses:** `200` `{ "data": MemberAccess }`, `404` `{ "error": "Member not found" }`.

#### `PUT /api/v1/members/:npm/access`
- **Auth:** `Permission('members:assign_access')`
- **Body:** `MemberAccessUpdateSchema` (`{ roleIds: string[], directPermissions: Permission[] }`)
- **Security Rules:**
  - Super Admin targets (`ADMIN_NPM_LIST`): only editable by another Super Admin (`403` otherwise).
  - Self-modification: non-Super Admins cannot modify their own access (`403`).
  - Anti-Escalation: non-Super Admins must hold all of the target member's existing `effectivePermissions` **and** all proposed `effectivePermissions` resulting from `roleIds` + `directPermissions` (`403` otherwise).
- **Behavior:** Atomically replaces `member_roles` and `member_permissions`, records `member_access.updated` audit log, and invalidates `memberAuthCache` for `npm`.
- **Responses:**
  - `200 OK`: `{ "data": MemberAccess }`
  - `400 Bad Request`: `{ "error": "One or more role IDs do not exist" }`
  - `403 Forbidden`: `{ "error": "Forbidden: cannot modify superadmin access" | "Forbidden: cannot modify your own access" | "Forbidden: cannot modify access for a member with permissions you do not hold" | "Forbidden: cannot grant permissions you do not hold" }`
  - `404 Not Found`: `{ "error": "Member not found" }`

#### `GET /api/v1/rbac/audit-logs`
- **Auth:** `Permission('rbac_audit:read')`
- **Query Params (`RbacAuditLogQuerySchema`):** `page` (default `1`), `limit` (default `20`, max `100`), `targetType` (`'role' | 'member_access'`), `actorNpm`
- **Response `200`:** Paginated `{ "data": RbacAuditLog[], "total", "page", "limit", "totalPages" }` ordered newest-first (`createdAt DESC, id DESC`).

#### `GET /api/v1/rbac/members`
- **Auth:** `AnyPermission(['roles:read', 'members:assign_access'])`
- **Query Params (`RbacMembersQuerySchema`):** `page` (default `1`), `limit` (default `20`, max `100`), `search`, `roleId`, `accessType` (`'all' | 'superadmin' | 'role' | 'direct'`)
- **Behavior:** Returns elevated members (Super Admins, role holders, and direct permission holders) without PII (`email` or `dateOfBirth`).
- **Response `200`:** Paginated `{ "data": RbacTrackedMember[], "total", "page", "limit", "totalPages" }`.
