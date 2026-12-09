import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const staticDir = join(rootDir, '.vercel', 'output', 'static');
const configPath = join(rootDir, '.vercel', 'output', 'config.json');
const baseSegment = 'lms';

if (!existsSync(staticDir)) {
  console.log('No .vercel/output/static directory found, skipping Vercel base patch.');
  process.exit(0);
}

// 1. Copy static assets into .vercel/output/static/lms/ so /lms/_astro/* and /lms/* resolve on Vercel
const targetBaseDir = join(staticDir, baseSegment);
mkdirSync(targetBaseDir, { recursive: true });

for (const entry of readdirSync(staticDir)) {
  if (entry === baseSegment) continue;
  cpSync(join(staticDir, entry), join(targetBaseDir, entry), { recursive: true, force: true });
}
console.log(`✓ Synced static assets into .vercel/output/static/${baseSegment}/`);

// 2. Add immutable cache-control header for /lms/_astro/* in .vercel/output/config.json
if (existsSync(configPath)) {
  const config = JSON.parse(readFileSync(configPath, 'utf-8'));
  const baseAssetSrc = `^/${baseSegment}/_astro(?:/(.*))$`;
  if (Array.isArray(config.routes) && !config.routes.some((r) => r.src === baseAssetSrc)) {
    config.routes.unshift({
      src: baseAssetSrc,
      headers: {
        'cache-control': 'public, max-age=31536000, immutable',
      },
      continue: true,
    });
    writeFileSync(configPath, JSON.stringify(config, null, 2));
    console.log(`✓ Added cache-control route for /${baseSegment}/_astro/* in .vercel/output/config.json`);
  }
}
