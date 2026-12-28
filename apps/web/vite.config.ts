import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // A service worker that serves the built app from Cache Storage, so it opens with no network.
    // Data is not cached here: React Query keeps that (see src/persist.ts).
    VitePWA({
      manifest: false, // public/manifest.webmanifest, linked from index.html
      injectRegister: 'script-defer',
      // ponytail: a new version waits until every tab of the app is closed, so a deploy never reloads
      // a half-filled form. Add a "New version, reload" prompt if updates need to land sooner.
      registerType: 'prompt',
      workbox: {
        // Lazy pages (calendar, analytics) and fonts too, so they open offline without a first visit.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        navigateFallback: '/index.html',
        // Same-origin API paths (the dev proxy, or a shared origin) are server routes, not app pages:
        // the Google OAuth callback and calendar feeds must reach the API.
        navigateFallbackDenylist: [/^\/v1\//],
      },
    }),
  ],
  server: {
    // Listen on the LAN so phones etc. can open http://<hostname>.local:5173.
    host: true,
    // Vite 403s unknown hostnames (DNS-rebinding guard); allow mDNS names and Tailscale MagicDNS.
    allowedHosts: ['.local', '.ts.net'],
    // Same-origin API in dev (pairs with VITE_API_URL=/): no CORS, cookies just work from any device.
    proxy: { '/v1': 'http://localhost:3000' },
  },
});
