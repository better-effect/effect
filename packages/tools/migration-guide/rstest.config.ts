import path from 'node:path';
import { defineConfig } from '@rstest/core';

const source = (name: string): string =>
  path.resolve(import.meta.dirname, `../../${name}/src/index.ts`);

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  testTimeout: 60_000,
  pool: { execArgv: ['--conditions=@better-effect/source'] },
  passWithNoTests: true,
  source: {
    include: [
      path.resolve(import.meta.dirname, '../../../docs'),
      path.resolve(import.meta.dirname, '../../../packages'),
    ],
  },
  resolve: {
    alias: {
      '@better-effect/core': source('core'),
      '@better-effect/kernel': source('kernel'),
      '@better-effect/schedule': source('schedule'),
      '@better-effect/cache': source('cache'),
      '@better-effect/wire': source('wire'),
      '@better-effect/test': source('test'),
    },
  },
});
