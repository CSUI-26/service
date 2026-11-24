import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function runPnpm(args) {
  const isWin = process.platform === 'win32';
  const res = spawnSync(
    isWin ? 'cmd.exe' : 'pnpm',
    isWin ? ['/d', '/s', '/c', 'pnpm', ...args] : args,
    { cwd: rootDir, stdio: 'inherit' },
  );
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const envPath = path.join(rootDir, '.env');
const devExamplePath = path.join(rootDir, '.env.dev.example');
if (!existsSync(envPath) && existsSync(devExamplePath)) {
  copyFileSync(devExamplePath, envPath);
  console.log('Created .env from .env.dev.example');
}

const sharedDist = path.join(rootDir, 'packages', 'shared', 'dist', 'index.js');
if (!existsSync(sharedDist)) {
  runPnpm(['--filter', '@zenith/shared', 'run', 'build']);
}

runPnpm(['--filter', '@zenith/backend', 'run', 'dev:bootstrap']);
