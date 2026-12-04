import { defineConfig } from 'vite';

// The mount check's page (test/browser/check-mount.mjs): built into dist/, never shipped.
export default defineConfig({
  root: 'test/browser',
  base: './',
  logLevel: 'warn',
  build: { outDir: '../../dist/mount-check', emptyOutDir: true, modulePreload: { polyfill: false } },
});
