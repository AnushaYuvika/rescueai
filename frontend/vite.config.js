/* global process */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local dev: /api is proxied to the backend. The ops key is typed into the login screen; it is never
// read from a file or compiled into the bundle.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.VITE_PROXY_TARGET || 'http://localhost:5000', changeOrigin: true },
    },
  },
});

