import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, /api is proxied to the Nest.js server. In production set VITE_API_URL
// to the Vercel-hosted API base (e.g. https://dentalflow-api.vercel.app/api).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
