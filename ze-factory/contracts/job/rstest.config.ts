import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
