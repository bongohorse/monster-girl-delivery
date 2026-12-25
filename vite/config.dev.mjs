import { defineConfig } from 'vite';
import { createBuildDefines } from './buildMetadata.mjs';

export default defineConfig({
  base: './',
  define: createBuildDefines(),
  server: {
    port: 8080,
  },
});
