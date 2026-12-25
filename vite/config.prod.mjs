import { defineConfig } from 'vite';
import { assetPipelinePlugin } from '../scripts/assets/AssetEntrypoints.ts';
import { createBuildDefines } from './buildMetadata.mjs';

const androidDirectorBuild = process.env.MGD_ANDROID_DIRECTOR_BUILD === '1';

export default defineConfig({
  base: './',

  define: {
    ...createBuildDefines(),
    ...(androidDirectorBuild ? { 'import.meta.env.DEV': 'true' } : {}),
  },

  logLevel: 'warn',

  build: {
    // Phaser alone is 1.5 MB; warn only when something beyond that grows.
    chunkSizeWarningLimit: 1_600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'phaser',
              test: /node_modules[\\/]phaser/,
            },
          ],
        },
      },
    },
  },

  plugins: [assetPipelinePlugin()],
});
