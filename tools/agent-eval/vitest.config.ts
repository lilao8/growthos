import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  envDir: false,
  resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } },
  test: { name: 'agent-eval', environment: 'node', include: ['tools/agent-eval/run.eval.ts'], testTimeout: 30_000 },
});
