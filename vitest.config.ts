import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Runner contention on CI pushed ordinary tests past the 5s default twice
    // (preflight-health once, an e2e hook once) — false reds. Heavy imaging
    // tests (encrypted chains, real file I/O) legitimately need more than 15s
    // on a busy machine, so the bound is 60s. Real hangs are still caught.
    testTimeout: 60_000,
    hookTimeout: 30_000,
    include: ['test/**/*.test.{ts,tsx}'],
    exclude: ['node_modules', 'dist'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['test/**', 'dist/**']
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  }
});
