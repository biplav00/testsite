import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { host: '127.0.0.1', proxy: { '^/api/': { target: 'http://127.0.0.1:8080', ws: true }, '^/docs(/|$)': 'http://127.0.0.1:8080' } },
});
