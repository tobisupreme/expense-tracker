import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Listen on the LAN so phones etc. can open http://<hostname>.local:5173.
    host: true,
    // Vite 403s unknown hostnames (DNS-rebinding guard); allow mDNS names and Tailscale MagicDNS.
    allowedHosts: ['.local', '.ts.net'],
    // Same-origin API in dev (pairs with VITE_API_URL=/): no CORS, cookies just work from any device.
    proxy: { '/v1': 'http://localhost:3000' },
  },
});
