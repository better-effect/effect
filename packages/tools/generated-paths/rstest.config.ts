import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testTimeout: 60_000,
  pool: { execArgv: ['--conditions=@better-effect/source'] },
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
