import type { ESLint, Linter } from 'eslint';

export const OURS = '@better-effect';
export const LOCAL = 'local';
export const SOURCE_FILES: readonly string[] = Object.freeze(['packages/*/src/**/*.ts']);
export const TOOLING_PACKAGES: readonly string[] = Object.freeze([
  'packages/cli/**',
  'packages/lint/**',
]);
export const KERNEL_FILES: readonly string[] = Object.freeze(['packages/kernel/**']);
export const SOURCE_RULES: readonly string[] = Object.freeze(['no-top-level-await']);
export const RUNTIME_RULES: readonly string[] = Object.freeze([
  'core-mcwa-only',
  'no-runtime-sniffing',
]);
export const STATE_RULE = 'local/no-module-state';
export const KERNEL_RULE = 'kernel-boundary';
export const BORDER_OPTIONS: Readonly<Record<string, Readonly<Record<string, unknown>>>> =
  Object.freeze({
    'airlock-at-edges': Object.freeze({ allowDirs: Object.freeze(['packages/kernel']) }),
    'unwrap-at-edges': Object.freeze({
      allowDirs: Object.freeze(['packages/kernel']),
      anywhere: true,
    }),
  });

export interface BorrowedEntry {
  readonly id: string;
  readonly options: readonly unknown[];
}

export interface RuleSources {
  readonly ours: ESLint.Plugin;
  readonly local: ESLint.Plugin;
  readonly borrowed: readonly BorrowedEntry[];
}

export const fullSet: (sources: RuleSources) => readonly Linter.Config[] = () => {
  throw new Error('not implemented');
};
