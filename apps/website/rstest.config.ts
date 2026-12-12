import { defineConfig } from '@rstest/core';

export const TEST_TIMEOUT_MS = 120_000;

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  testTimeout: TEST_TIMEOUT_MS,
});
