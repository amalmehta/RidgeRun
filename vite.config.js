import { defineConfig } from 'vite';

// Relative paths, so the built page works at any address, including amalmehta.github.io/RidgeRun/.
export default defineConfig({ base: './', build: { target: 'es2023', chunkSizeWarningLimit: 1200 } });
