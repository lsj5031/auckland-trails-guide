/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

import { cloudflare } from "@cloudflare/vite-plugin";

const rootDir = dirname(fileURLToPath(import.meta.url));

/** 12-char hex hash of one or more files, matching what sync-trails emits. */
function contentHash(files: string[]) {
  const hash = createHash('sha256');
  for (const file of files) {
    if (existsSync(file)) hash.update(readFileSync(file));
  }
  return hash.digest('hex').slice(0, 12);
}

/**
 * Content hash of the summaries file, injected as __SUMMARIES_VERSION__ so its
 * fetch can be cache-busted. Per-trail fetches use the per-trail version stored
 * inside each summary instead of a global hash.
 */
function summariesVersion() {
  return contentHash([join(rootDir, 'public', 'trail-summaries.json')]);
}

/** Content hash of the route-audit snapshot, used to cache-bust its fetch. */
function auditDataVersion() {
  return contentHash([join(rootDir, 'public', 'route-audit-data.json')]);
}

export default defineConfig(() => {
  return {
    define: {
      __SUMMARIES_VERSION__: JSON.stringify(summariesVersion()),
      __AUDIT_DATA_VERSION__: JSON.stringify(auditDataVersion()),
    },
    plugins: [react(), tailwindcss(), cloudflare()],
    build: {
      // maplibre-gl is code-split and lazy-loaded (see components/Map.tsx) but
      // still ships as one ~1 MB chunk; the default 500 kB threshold only
      // re-reports that on every build.
      chunkSizeWarningLimit: 1100,
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify — file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test-setup.ts'],
    },
  };
});
