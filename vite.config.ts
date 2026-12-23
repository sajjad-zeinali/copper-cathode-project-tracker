import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { assertProductionEnv } from './src/lib/envGuard.ts';

// Phase 07A: local-only build. Relative base keeps HashRouter deep links
// working from any static subpath; the GitHub Pages base (decision A1)
// is applied in the deployment phase, not here.
// Phase 07F: production builds fail clearly without Supabase env vars
// instead of silently falling back to the fixture preview.
export default defineConfig(({ mode }) => {
  assertProductionEnv(mode, loadEnv(mode, '.', ''));
  return {
    base: './',
    plugins: [react()],
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
    },
  };
});
