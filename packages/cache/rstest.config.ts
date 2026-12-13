import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  // workaround: #2840
  testTimeout: 30_000,
  // workaround: #2840
  retry: 2,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
