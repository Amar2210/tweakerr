import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Build each page independently: singlefile cannot safely inline a shared multi-entry
// chunk graph. The second invocation keeps its sibling output. Both work from file://.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [viteSingleFile()],
  server: {
    open: '/tweakerr.html',
    // Windows edits on /mnt/c do not reliably emit file events inside WSL.
    // Poll there so the local preview cannot keep serving old source modules.
    watch: process.env.WSL_DISTRO_NAME ? { usePolling: true, interval: 300 } : undefined,
  },
  build: {
    emptyOutDir: mode !== 'markdown',
    rollupOptions: { input: mode === 'markdown' ? 'markdown.html' : 'tweakerr.html' },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
  },
}));
