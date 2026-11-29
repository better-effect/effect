import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['scripts/test/**/*.spec.ts', 'lint-fixtures/test/**/*.spec.ts'],
  testEnvironment: 'node',
  testTimeout: 60_000,
  passWithNoTests: true,
});
