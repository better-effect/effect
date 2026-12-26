import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { MeasureError, SizeCheckError } from './size-check-error.ts';

export interface SizeBudget {
  readonly entry: string;
  readonly standalone?: boolean;
}

export interface SizeMeasure {
  readonly raw: number;
  readonly minified: number;
  readonly gzip: number;
  readonly code: string;
}

export const DEFAULT_BUDGETS_FILE = 'size-budgets.json';

export const SIZE_BUILD_TARGET = 'es2022';

export const GZIP_LEVEL = 9;

export const EXIT_OK = 0;

export const EXIT_FAILED = 1;

export const EXIT_USAGE = 2;

export const gzipSize: (code: string) => number = notImplemented;

export const EXTERNAL_IMPORTS: readonly string[] = Object.freeze([
  '@better-effect/*',
  'node:*',
  'zod',
  'zod/*',
]);

export const STANDALONE_EXTERNAL_IMPORTS: readonly string[] = Object.freeze([
  'node:*',
  'zod',
  'zod/*',
]);

export const parseBudgets: (
  text: string,
) => Promise<Result<ReadonlyMap<string, SizeBudget>, SizeCheckError>> = notImplemented;

export const measure: (
  entryPath: string,
  standalone?: boolean,
) => Promise<Result<SizeMeasure, MeasureError>> = notImplemented;

export const main: (args: readonly string[], cwd: string) => Promise<number> = notImplemented;
