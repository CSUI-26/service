import '../config/env.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sql as drizzleSql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, sql } from './client.js';
import { members, programs } from './schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(__dirname, '../../drizzle');
const backendDir = path.resolve(__dirname, '../..');

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForDatabase(maxAttempts = 20, delayMs = 750) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await sql`SELECT 1`;
      return;
    } catch (err) {
      if (attempt === maxAttempts) {
        const target = process.env.DATABASE_URL || 'postgres://zenith:devpass@127.0.0.1:5433/zenith_dev';
        console.error(`\nPostgreSQL is not reachable at ${target}.`);
        console.error('Start the dev database first with:\n  docker compose -f compose.dev.yml up -d\n');
        throw err;
      }
      await sleep(delayMs);
    }
  }
}

function runBackendScript(script: string) {
  const isWin = process.platform === 'win32';
  const res = spawnSync(
    isWin ? 'cmd.exe' : 'pnpm',
    isWin ? ['/d', '/s', '/c', 'pnpm', 'run', script] : ['run', script],
    { cwd: backendDir, stdio: 'inherit' },
  );
  if (res.status !== 0) {
    throw new Error(`pnpm run ${script} failed with exit code ${res.status ?? 1}`);
  }
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.log('Skipping dev bootstrap in production.');
    return;
  }

  await waitForDatabase();
  await migrate(db, { migrationsFolder });

  const [programCountRow] = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(programs);
  const [memberCountRow] = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(members);

  const needsBaseSeed = (programCountRow?.count ?? 0) === 0;
  const needsDevSeed = (memberCountRow?.count ?? 0) === 0;

  await sql.end();

  if (needsBaseSeed) {
    console.log('Database has no programs yet; running initial pnpm seed...');
    runBackendScript('seed');
  }
  if (needsDevSeed) {
    console.log('Database has no members yet; running pnpm seed:dev...');
    runBackendScript('seed:dev');
  }
  if (!needsBaseSeed && !needsDevSeed) {
    console.log('Dev database ready (migrations up to date, data present).');
  }
}

main().catch((err) => {
  console.error('Dev bootstrap failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
