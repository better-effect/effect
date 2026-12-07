import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export const OXLINT_SUFFIX = ' (oxlint --fix-suggestions)';
export const OXLINT_CONFIG_FILE = '.oxlintrc.json';
export const OXLINT_FIX_FLAG = '--fix-suggestions';
export const OXLINT_PRINT_FLAG = '--print-config';
export const OXLINT_EXIT_CLEAN = 0;
export const OXLINT_EXIT_FINDINGS = 1;

export interface SweepFailure {
  readonly name: 'SweepError';
  readonly message: string;
}

export type Format = (file: string, text: string) => Result<string, SweepFailure>;

export interface OxlintReplay {
  readonly hasReplay: (rule: string) => Promise<Result<boolean, SweepFailure>>;
  readonly replayedText: (
    file: string,
    rule: string,
    text: string,
  ) => Promise<Result<string, SweepFailure>>;
}

async function unavailable<T>(
  value: T,
  ...used: readonly unknown[]
): Promise<Result<T, SweepFailure>> {
  notImplemented(...used);
  return await Promise.resolve(ok(value));
}

export function oxlintBin(): string {
  notImplemented();
  return '';
}

export function isOxlintEntry(entry: string): boolean {
  notImplemented(entry);
  return false;
}

export function ruleOfEntry(entry: string): string {
  notImplemented(entry);
  return entry;
}

export function createOxlintReplay(root: string, format: Format): OxlintReplay {
  notImplemented(root, format);
  return {
    hasReplay: async (rule) => await unavailable(false, rule),
    replayedText: async (file, rule, text) => await unavailable('', file, rule, text),
  };
}
