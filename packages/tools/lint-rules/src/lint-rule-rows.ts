import { notImplemented } from '@better-effect/kernel';

export type LintTool = 'eslint' | 'oxlint';
export interface MissingRow {
  readonly rule: string;
  readonly tools: readonly LintTool[];
}
export const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';
export const OXLINT_TYPESCRIPT_PREFIX = 'typescript/';
export const BETTER_EFFECT_PREFIX = '@better-effect/';
export const LOCAL_PREFIX = 'local/';
export const LINT_TOOLS: readonly LintTool[] = Object.freeze(['eslint', 'oxlint']);
export const OXLINT_CORE_SCOPE = 'eslint';
type Enabled = Readonly<Record<LintTool, readonly string[]>>;
export interface CatalogueModules {
  readonly catalogue: unknown;
  readonly borrowed: unknown;
  readonly rootBlocks: unknown;
}
export interface RowFiles {
  readonly catalogue: string;
  readonly rows: string;
  readonly config: string;
}
export const canonicalId: (id: string) => string = notImplemented;
export const rowIdsOf: (modules: CatalogueModules) => readonly string[] = notImplemented;
export const enabledFromEslint: (configs: readonly unknown[]) => readonly string[] = notImplemented;
export const enabledFromOxlint: (printedConfig: string, ruleList: string) => readonly string[] =
  notImplemented;
export const checkedRules: (enabled: Enabled) => readonly string[] = notImplemented;
export const missingRows: (enabled: Enabled, rowIds: readonly string[]) => readonly MissingRow[] =
  notImplemented;
export const formatMissing: (row: MissingRow, rowsFile: string) => string = notImplemented;
