import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  passWithNoTests: true,
  // T-1285: the 5 s default flakes when the machine is loaded (parallel agents, nx run-many):
  // cache specs measure timing-sensitive scheduling (many waiters).
  // A generous ceiling only affects hanging tests; passing tests are not slowed down.
  testTimeout: 30_000,
  // T-1319: `[B-Request-coreother04-09]` compares wall-clock of 20000 vs 2000 waiters; a load spike
  // inside one sample (nx run-many --parallel, other agents) breaks the ratio although nothing is
  // slow. A genuine super-linear regression fails every attempt, so two retries only absorb noise.
  retry: 2,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
