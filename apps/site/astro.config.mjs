import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

// SITE_URL drives canonical URLs and the sitemap; set it per environment at build time.
export default defineConfig({
  site: process.env.SITE_URL ?? 'http://localhost:4321',
  trailingSlash: 'never',
  // Dev server on the LAN (http://<hostname>.local:4321); Vite 403s other hostnames.
  server: { host: true, allowedHosts: ['.local', '.ts.net'] },
  build: { format: 'file' }, // /features.html served at /features (no trailing-slash duplicates)
  integrations: [sitemap({ filter: (page) => !page.includes('/404') })],
  vite: { plugins: [tailwindcss()] },
});
