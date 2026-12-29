import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/core';
import type { LintRuleRowsError } from './lint-rule-rows-error.ts';
import type { RowFiles } from './lint-rule-rows.ts';

export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;
export interface ConfigSources {
  readonly eslint: (
    cwd: string,
    patterns: readonly string[],
  ) => Promise<Result<readonly unknown[], LintRuleRowsError>>;
  readonly oxlintConfig: (cwd: string) => Promise<Result<string, LintRuleRowsError>>;
  readonly oxlintRules: (cwd: string) => Promise<Result<string, LintRuleRowsError>>;
  readonly rowIDs: (
    cwd: string,
    files: RowFiles,
  ) => Promise<Result<readonly string[], LintRuleRowsError>>;
}
export const main: (
  args: readonly string[],
  cwd: string,
  sources?: ConfigSources,
) => Promise<number> = notImplemented;
