import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  testTimeout: 60_000,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
