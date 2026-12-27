/* global process */
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Social previews need absolute URLs. Set VITE_SITE_URL to the production origin; the default is the
// current Vercel deployment.
function siteUrl(mode) {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return (env.VITE_SITE_URL || 'https://dellivery-rescueai.vercel.app').replace(/\/+$/, '');
}

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', siteUrl(mode)) },
  ],
  server: {
    port: 5173,
    // Local dev: /api is proxied to the backend. No credential is read from a file or bundled.
    proxy: { '/api': { target: process.env.VITE_PROXY_TARGET || 'http://localhost:5000', changeOrigin: true } },
  },
}));
