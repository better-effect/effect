import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export const NO_FILE_REASONS: readonly string[] = Object.freeze([
  'file-not-found',
  'all-matched-files-ignored',
]);
export interface ModuleStateFlags {
  readonly root: string;
  readonly fix: boolean;
  readonly files: readonly string[];
  readonly plugin: string | undefined;
  readonly glob: string | undefined;
  readonly ignores: readonly string[];
}
export const lintFiles: (
  root: string,
  config: readonly Linter.Config[],
  patterns: string | readonly string[],
  fix?: ESLint.Options['fix'],
) => Promise<Result<readonly ESLint.LintResult[], ScriptIoError>> = notImplemented;
export const writeFixes: (
  results: readonly ESLint.LintResult[],
) => Promise<Result<void, ScriptIoError>> = notImplemented;
export const loadPlugin: (file: string) => Promise<Result<unknown, ScriptIoError>> = notImplemented;
export const readFlags: (
  args: readonly string[],
  defaultRoot: string,
) => Promise<Result<ModuleStateFlags, ScriptIoError>> = notImplemented;
