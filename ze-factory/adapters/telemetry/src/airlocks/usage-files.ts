import type { UsageFiles } from '@better-effect/zf-harness-contract/otel';
import { nestedFiles, queryRows, realPath } from './harness-files.ts';
import { readLines } from './otel-files.ts';

export const USAGE_FILES: UsageFiles = Object.freeze({
  queryRows,
  nestedFiles,
  readLines,
  realPath,
});
