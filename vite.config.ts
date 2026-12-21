import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
  },
  optimizeDeps: {
    include: ['three', 'postprocessing'],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
