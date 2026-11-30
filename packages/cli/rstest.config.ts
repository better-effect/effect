import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  // T-1285: the 5 s default flakes when the machine is loaded (parallel agents, nx run-many):
  // cli specs run the real migration pipeline (ts-morph / tsc programs) and spawn processes.
  // A generous ceiling only affects hanging tests; passing tests are not slowed down.
  testTimeout: 30_000,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
