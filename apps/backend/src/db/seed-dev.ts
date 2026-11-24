import '../config/env.js';
import { ADMIN_PRESET_PERMISSIONS } from '@zenith/shared';
import { inArray, sql } from 'drizzle-orm';
import { ADMIN_NPM_LIST } from '../config/auth.js';
import { db } from './client.js';
import {
  contentRequests,
  feedbackThreads,
  memberPermissions,
  memberRoles,
  members,
  programs,
  rolePermissions,
  roles,
} from './schema.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('SECURITY ERROR: seed-dev.ts must never run when NODE_ENV=production');
}

const DEFAULT_DEV_SUPER_ADMIN_NPM = ADMIN_NPM_LIST[0] || '2606888572';

const CURATOR_PERMISSIONS = [
  'programs:update',
  'courses:create',
  'courses:update',
  'gallery:create',
  'gallery:update',
  'gallery:delete',
  'activities:create',
  'activities:update',
  'members:read_pii',
] as const;

const MODERATOR_PERMISSIONS = [
  'content_requests:read_all',
  'content_requests:manage',
  'feedback:read_all',
  'feedback:manage',
] as const;

async function main() {
  console.log('Seeding local development RBAC personas and sample data...');

  await db
    .insert(programs)
    .values([
      {
        id: 'ilmu-komputer',
        name: 'Ilmu Komputer',
        slug: 'ilmu-komputer',
        description: 'Computer Science undergraduate program at Fasilkom UI.',
        careers: ['Software Engineer', 'ML Engineer', 'Systems Architect'],
        courseMapUrl: 'https://cs.ui.ac.id',
        driveUrl: 'https://drive.google.com',
      },
      {
        id: 'sistem-informasi',
        name: 'Sistem Informasi',
        slug: 'sistem-informasi',
        description: 'Information Systems undergraduate program at Fasilkom UI.',
        careers: ['Product Manager', 'Data Analyst', 'Enterprise Architect'],
        courseMapUrl: 'https://cs.ui.ac.id',
        driveUrl: 'https://drive.google.com',
      },
    ])
    .onConflictDoNothing({ target: programs.id });

  const existingPrograms = await db.select({ id: programs.id }).from(programs);
  const primaryProgramId = existingPrograms[0]?.id ?? 'ilmu-komputer';
  const secondaryProgramId = existingPrograms[1]?.id ?? primaryProgramId;

  const devPersonas = [
    {
      npm: DEFAULT_DEV_SUPER_ADMIN_NPM,
      email: `superadmin.${DEFAULT_DEV_SUPER_ADMIN_NPM}@dev.csui.local`,
      name: 'Dev Super Admin',
      namaPanggilan: 'Super Admin',
      programId: primaryProgramId,
      dateOfBirth: '2004-01-15',
      niche: 'Infrastructure & RBAC Governance',
      quotes: 'Seeded Super Admin (ADMIN_NPM_LIST).',
      foto: { config: { x: 50, y: 50, zoom: 1, aspect: '1:1' }, url: '' },
    },
    {
      npm: '2606990001',
      email: 'ops.admin@dev.csui.local',
      name: 'Dev Ops Admin',
      namaPanggilan: 'Ops Admin',
      programId: primaryProgramId,
      dateOfBirth: '2004-03-22',
      niche: 'Curriculum & Content Operations',
      quotes: 'Has system_admin role (23 operational permissions, no governance).',
      foto: { config: { x: 50, y: 50, zoom: 1, aspect: '1:1' }, url: '' },
    },
    {
      npm: '2606990002',
      email: 'curator@dev.csui.local',
      name: 'Dev Media Curator',
      namaPanggilan: 'Curator',
      programId: secondaryProgramId,
      dateOfBirth: '2004-07-08',
      niche: 'Courses, Gallery & Activities',
      quotes: 'Holds custom dev-curator role + members:read_pii.',
      foto: { config: { x: 50, y: 50, zoom: 1, aspect: '1:1' }, url: '' },
    },
    {
      npm: '2606990003',
      email: 'moderator@dev.csui.local',
      name: 'Dev Requests Moderator',
      namaPanggilan: 'Moderator',
      programId: secondaryProgramId,
      dateOfBirth: '2004-10-19',
      niche: 'Content Requests & Feedback',
      quotes: 'Holds direct content_requests & feedback moderation permissions.',
      foto: { config: { x: 50, y: 50, zoom: 1, aspect: '1:1' }, url: '' },
    },
    {
      npm: '2606990004',
      email: 'member@dev.csui.local',
      name: 'Dev Regular Member',
      namaPanggilan: 'Regular',
      programId: primaryProgramId,
      dateOfBirth: '2005-02-01',
      niche: 'Student Member Self-Service',
      quotes: 'Unprivileged whitelisted member (/my-profile, /content-requests, /feedback).',
      foto: { config: { x: 50, y: 50, zoom: 1, aspect: '1:1' }, url: '' },
    },
  ];

  for (const persona of devPersonas) {
    await db
      .insert(members)
      .values(persona)
      .onConflictDoUpdate({
        target: members.npm,
        set: {
          email: persona.email,
          name: persona.name,
          namaPanggilan: persona.namaPanggilan,
          programId: persona.programId,
          dateOfBirth: persona.dateOfBirth,
          niche: persona.niche,
          quotes: persona.quotes,
        },
      });
  }

  await db
    .insert(roles)
    .values({
      id: 'role-admin',
      slug: 'admin',
      name: 'Admin',
      description: 'Standard operational administrator covering all non-RBAC management modules.',
    })
    .onConflictDoNothing();

  await db
    .insert(rolePermissions)
    .values(
      ADMIN_PRESET_PERMISSIONS.map((permission) => ({
        roleId: 'role-admin',
        permission,
      })),
    )
    .onConflictDoNothing();

  await db
    .insert(roles)
    .values({
      id: 'role-dev-curator',
      slug: 'dev-curator',
      name: 'Media & Course Editor',
      description: 'Dev sample custom role for gallery, activities, courses, and member PII.',
    })
    .onConflictDoUpdate({
      target: roles.id,
      set: {
        name: 'Media & Course Editor',
        description: 'Dev sample custom role for gallery, activities, courses, and member PII.',
      },
    });

  await db.delete(rolePermissions).where(inArray(rolePermissions.roleId, ['role-dev-curator']));
  await db.insert(rolePermissions).values(
    CURATOR_PERMISSIONS.map((permission) => ({
      roleId: 'role-dev-curator',
      permission,
    })),
  );

  const devNpms = devPersonas.map((p) => p.npm);
  await db.delete(memberRoles).where(inArray(memberRoles.memberNpm, devNpms));
  await db.delete(memberPermissions).where(inArray(memberPermissions.memberNpm, devNpms));

  await db
    .insert(memberRoles)
    .values([
      {
        memberNpm: '2606990001',
        roleId: 'role-admin',
        assignedByNpm: DEFAULT_DEV_SUPER_ADMIN_NPM,
      },
      {
        memberNpm: '2606990002',
        roleId: 'role-dev-curator',
        assignedByNpm: DEFAULT_DEV_SUPER_ADMIN_NPM,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(memberPermissions)
    .values(
      MODERATOR_PERMISSIONS.map((permission) => ({
        memberNpm: '2606990003',
        permission,
        grantedByNpm: DEFAULT_DEV_SUPER_ADMIN_NPM,
      })),
    )
    .onConflictDoNothing();

  const reqCountRows = await db.select({ count: sql<number>`count(*)::int` }).from(contentRequests);
  if ((reqCountRows[0]?.count ?? 0) === 0) {
    await db.insert(contentRequests).values([
      {
        authorNpm: '2606990004',
        contentType: 'achievement',
        title: 'ICPC Regional Bronze Submission',
        description: 'Sample member content request to test moderation workflow.',
        status: 'open',
      },
      {
        authorNpm: '2606990003',
        contentType: 'gallery',
        title: 'Cohort Gathering Photo Upload',
        description: 'Sample moderator-authored thread to test own-thread edit under read_all.',
        status: 'in_progress',
      },
    ]);
  }

  const fbCountRows = await db.select({ count: sql<number>`count(*)::int` }).from(feedbackThreads);
  if ((fbCountRows[0]?.count ?? 0) === 0) {
    await db.insert(feedbackThreads).values([
      {
        authorNpm: '2606990004',
        category: 'bug',
        title: 'Course Filter Reset Suggestion',
        description: 'Sample feedback thread created by regular member.',
        status: 'open',
      },
    ]);
  }

  console.log(`Seeded ${devPersonas.length} dev personas and sample RBAC roles.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
