import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import vercel from '@astrojs/vercel';
import react from '@astrojs/react';

export default defineConfig({
  site: 'https://lop12.com',
  base: '/lms',
  output: 'server',
  adapter: vercel(),
  integrations: [
    react(),
  ],
  vite: {
    plugins: [tailwindcss()],
    devToolbar: { enabled: false },
  },
});
