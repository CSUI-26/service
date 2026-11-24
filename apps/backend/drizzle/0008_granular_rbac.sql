CREATE TABLE IF NOT EXISTS "roles" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" integer DEFAULT extract(epoch from now())::int NOT NULL,
	"updated_at" integer DEFAULT extract(epoch from now())::int NOT NULL,
	CONSTRAINT "roles_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "role_permissions" (
	"role_id" text NOT NULL,
	"permission" text NOT NULL,
	CONSTRAINT "role_permissions_role_id_permission_pk" PRIMARY KEY("role_id","permission")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "member_roles" (
	"member_npm" text NOT NULL,
	"role_id" text NOT NULL,
	"assigned_by_npm" text,
	"assigned_at" integer DEFAULT extract(epoch from now())::int NOT NULL,
	CONSTRAINT "member_roles_member_npm_role_id_pk" PRIMARY KEY("member_npm","role_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "member_permissions" (
	"member_npm" text NOT NULL,
	"permission" text NOT NULL,
	"granted_by_npm" text,
	"granted_at" integer DEFAULT extract(epoch from now())::int NOT NULL,
	CONSTRAINT "member_permissions_member_npm_permission_pk" PRIMARY KEY("member_npm","permission")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rbac_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_npm" text,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"before_state" jsonb,
	"after_state" jsonb,
	"created_at" integer DEFAULT extract(epoch from now())::int NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "member_roles" ADD CONSTRAINT "member_roles_member_npm_members_npm_fk" FOREIGN KEY ("member_npm") REFERENCES "public"."members"("npm") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "member_roles" ADD CONSTRAINT "member_roles_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "member_roles" ADD CONSTRAINT "member_roles_assigned_by_npm_members_npm_fk" FOREIGN KEY ("assigned_by_npm") REFERENCES "public"."members"("npm") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "member_permissions" ADD CONSTRAINT "member_permissions_member_npm_members_npm_fk" FOREIGN KEY ("member_npm") REFERENCES "public"."members"("npm") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "member_permissions" ADD CONSTRAINT "member_permissions_granted_by_npm_members_npm_fk" FOREIGN KEY ("granted_by_npm") REFERENCES "public"."members"("npm") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "rbac_audit_logs" ADD CONSTRAINT "rbac_audit_logs_actor_npm_members_npm_fk" FOREIGN KEY ("actor_npm") REFERENCES "public"."members"("npm") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_member_roles_role" ON "member_roles" USING btree ("role_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_rbac_audit_logs_created_at" ON "rbac_audit_logs" USING btree ("created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_rbac_audit_logs_target" ON "rbac_audit_logs" USING btree ("target_type","target_id");
--> statement-breakpoint
INSERT INTO "roles" ("id", "slug", "name", "description")
VALUES (
	'role-admin',
	'admin',
	'Admin',
	'Operational administrator role with curriculum, member, showcase, and inbox access.'
)
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT r."id", p."permission"
FROM "roles" r
CROSS JOIN (
	VALUES
		('programs:create'),
		('programs:update'),
		('programs:delete'),
		('courses:create'),
		('courses:update'),
		('courses:delete'),
		('members:create'),
		('members:update'),
		('members:delete'),
		('members:read_pii'),
		('achievements:create'),
		('achievements:update'),
		('achievements:delete'),
		('gallery:create'),
		('gallery:update'),
		('gallery:delete'),
		('activities:create'),
		('activities:update'),
		('activities:delete'),
		('content_requests:read_all'),
		('content_requests:manage'),
		('feedback:read_all'),
		('feedback:manage')
) AS p("permission")
WHERE r."slug" = 'admin'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DO $$ BEGIN
 IF EXISTS (
  SELECT 1
  FROM information_schema.columns
  WHERE table_schema = 'public'
   AND table_name = 'members'
   AND column_name = 'role'
 ) THEN
  INSERT INTO "member_roles" ("member_npm", "role_id")
  SELECT m."npm", r."id"
  FROM "members" m
  CROSS JOIN "roles" r
  WHERE m."role" = 'admin'
   AND r."slug" = 'admin'
  ON CONFLICT DO NOTHING;
 END IF;
END $$;
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_members_role";
--> statement-breakpoint
ALTER TABLE "members" DROP COLUMN IF EXISTS "role";
