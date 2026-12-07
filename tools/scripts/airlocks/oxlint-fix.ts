import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';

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

export const oxlintBin: () => string = notImplemented;

export const isOxlintEntry: (entry: string) => boolean = notImplemented;

export const ruleOfEntry: (entry: string) => string = notImplemented;

export const createOxlintReplay: (root: string, format: Format) => OxlintReplay = notImplemented;
