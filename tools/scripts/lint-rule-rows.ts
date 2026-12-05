import { NamedError } from '@better-effect/core';

class RowsStubError extends NamedError('RowsStubError')<{ readonly message: string }> {}

export type LintTool = 'eslint' | 'rslint' | 'oxlint';

export interface MissingRow {
  readonly rule: string;
  readonly tools: readonly LintTool[];
}

export const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';
export const OXLINT_TYPESCRIPT_PREFIX = 'typescript/';
export const BETTER_EFFECT_PREFIX = '@better-effect/';
export const LOCAL_PREFIX = 'local/';
export const ROWS_FILE = 'packages/lint/src/catalogue/borrowed.ts';

export function canonicalId(id: string): string {
  throw new RowsStubError({ message: `not implemented: ${id}` });
}

export function enabledFromEslint(configs: readonly unknown[]): readonly string[] {
  throw new RowsStubError({ message: `not implemented: ${String(configs.length)} configs` });
}

export function enabledFromRslint(entries: unknown): readonly string[] {
  throw new RowsStubError({ message: `not implemented: ${typeof entries}` });
}

export function enabledFromOxlint(printedConfig: string, ruleList: string): readonly string[] {
  throw new RowsStubError({
    message: `not implemented: ${String(printedConfig.length)} ${String(ruleList.length)}`,
  });
}

export function missingRows(
  enabled: Readonly<Record<LintTool, readonly string[]>>,
  rowIds: readonly string[],
): readonly MissingRow[] {
  throw new RowsStubError({
    message: `not implemented: ${String(enabled.eslint.length)} ${String(rowIds.length)}`,
  });
}

export function formatMissing(missing: MissingRow): string {
  throw new RowsStubError({ message: `not implemented: ${missing.rule}` });
}
