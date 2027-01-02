import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
