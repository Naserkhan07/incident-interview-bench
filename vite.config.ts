import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2020',
    sourcemap: false,
    cssCodeSplit: true,
    emptyOutDir: true
  },
  preview: {
    host: true,
    port: 4173
  },
  server: {
    host: true,
    port: 5173
  }
});
