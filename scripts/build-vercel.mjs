import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const astroBin = join(rootDir, 'node_modules', 'astro', 'bin', 'astro.mjs');

const res = spawnSync(process.execPath, [astroBin, 'build'], {
  cwd: rootDir,
  stdio: 'inherit',
  env: { ...process.env, DEPLOY_TARGET: 'vercel' },
});

process.exit(res.status ?? 1);
