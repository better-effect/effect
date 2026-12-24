import { defineConfig } from '@rstest/core';

export default defineConfig({
  tools: { swc: { jsc: { transform: { react: { runtime: 'automatic' } } } } },
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
