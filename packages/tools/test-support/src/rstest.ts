import type { RstestConfig } from '@rstest/core';

const SOURCE_CONDITION = '@better-effect/source';

export function toolTestConfig(testTimeout: number): RstestConfig {
  return {
    include: ['test/**/*.spec.ts'],
    testEnvironment: 'node',
    testTimeout,
    pool: { execArgv: [`--conditions=${SOURCE_CONDITION}`] },
    passWithNoTests: true,
    resolve: { conditionNames: [SOURCE_CONDITION, 'import', 'default'] },
  };
}
