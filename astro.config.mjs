import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';
import vercel from '@astrojs/vercel';
import react from '@astrojs/react';

const deployTarget = (process.env.DEPLOY_TARGET || 'cloudflare').toLowerCase();
const isVercel = deployTarget === 'vercel';

export default defineConfig({
  site: isVercel ? 'https://lms.lop12.com' : 'https://lop12.com',
  ...(isVercel ? {} : { base: '/lms' }),
  output: 'server',
  adapter: isVercel ? vercel() : cloudflare(),
  integrations: [
    react(),
  ],
  vite: {
    plugins: [tailwindcss()],
    devToolbar: { enabled: false },
    ...(isVercel
      ? {}
      : {
          // Cloudflare's SSR entrypoint is generated/loaded by the Astro adapter.
          // Pre-bundling it can leave a stale deps_ssr file after config or adapter
          // changes, causing /v-sat (and other first-hit SSR routes) to fail in dev.
          optimizeDeps: {
            exclude: [
              '@astrojs/cloudflare/entrypoints/server',
              '@astrojs/cloudflare/entrypoints/server.js',
            ],
          },
          ssr: {
            optimizeDeps: {
              exclude: [
                '@astrojs/cloudflare/entrypoints/server',
                '@astrojs/cloudflare/entrypoints/server.js',
              ],
            },
          },
        }),
  },
});
