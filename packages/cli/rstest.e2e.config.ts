import { defineConfig } from '@rstest/core';

export const E2E_TEST_TIMEOUT_MS = 300_000;

export default defineConfig({
  include: ['test/**/*.e2e.spec.ts'],
  testEnvironment: 'node',
  testTimeout: E2E_TEST_TIMEOUT_MS,
  passWithNoTests: true,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
