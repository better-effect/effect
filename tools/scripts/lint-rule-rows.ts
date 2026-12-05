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
  throw notImplemented(id);
}

export function enabledFromEslint(configs: readonly unknown[]): readonly string[] {
  throw notImplemented(configs);
}

export function enabledFromRslint(entries: unknown): readonly string[] {
  throw notImplemented(entries);
}

export function enabledFromOxlint(printedConfig: string, ruleList: string): readonly string[] {
  throw notImplemented(printedConfig, ruleList);
}

export function missingRows(
  enabled: Readonly<Record<LintTool, readonly string[]>>,
  rowIds: readonly string[],
): readonly MissingRow[] {
  throw notImplemented(enabled, rowIds);
}

export function formatMissing(missing: MissingRow): string {
  throw notImplemented(missing);
}
