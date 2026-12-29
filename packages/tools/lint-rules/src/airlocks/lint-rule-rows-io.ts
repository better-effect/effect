import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/core';
import type { LintRuleRowsError } from '../lint-rule-rows-error.ts';
import type { RowFiles } from '../lint-rule-rows.ts';

export const OXLINT_BIN = 'node_modules/.bin/oxlint';
export const OUTPUT_LIMIT_BYTES: number = 16 * 1024 * 1024;
type Read<A> = Promise<Result<A, LintRuleRowsError>>;
export const eslintConfigs: (cwd: string, patterns: readonly string[]) => Read<readonly unknown[]> =
  notImplemented;
export const oxlintPrintedConfig: (cwd: string) => Read<string> = notImplemented;
export const oxlintRuleList: (cwd: string) => Read<string> = notImplemented;
export const catalogueRowIds: (cwd: string, files: RowFiles) => Read<readonly string[]> =
  notImplemented;
