import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  // workaround: #2080
  testTimeout: 30_000,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
