import { defineConfig } from '@rstest/core';
import { testTimes } from '@better-effect/tools-io/test-times';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  testTimeout: 180_000,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
  ...testTimes('zf-cli', import.meta.dirname),
});
