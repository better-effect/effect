import { notImplemented } from '@better-effect/kernel';
import type { PrIdentity } from '@better-effect/tools-changed-files/pr-identity';
import type { PrSizeEnvironment } from './pr-size-claims.ts';

export {
  countAddedLines,
  EMPTY_TREE,
  FORMATTER_ONLY_TRAILER,
  GENERATED_ATTRIBUTE,
  SPEC_SUFFIX,
} from './pr-size-claims.ts';
export type { FormatterClaim, PrSizeEnvironment } from './pr-size-claims.ts';

export const PR_SIZE_WARN_LINES = 1000;
export const PR_SIZE_MAX_LINES = 2000;
export const DEFAULT_BASE_REF = 'origin/main';
export const ENV_REPOSITORY = 'GITHUB_REPOSITORY';
export const ENV_LABELS = 'PR_SIZE_LABELS';
export const EXEMPT_LABEL = 'epic-merge';

export interface Reconciliation {
  readonly total: number;
  readonly applied: number;
}

export interface VerdictInput {
  readonly added: number;
  readonly guide: string;
}

export interface Verdict {
  readonly code: 0 | 1;
  readonly lines: readonly string[];
}

export type LabelReader = (repository: string, pr: number, env: PrSizeEnvironment) => string;

export interface PrSizeOptions {
  readonly env: PrSizeEnvironment;
  readonly cwd: string;
  readonly guide: string;
  readonly formatter?: string;
}

export const reconcile: (
  raw: ReadonlyMap<string, number>,
  w: ReadonlyMap<string, number>,
  credit: ReadonlyMap<string, number>,
) => Reconciliation = notImplemented;

export const evaluate: (input: VerdictInput) => Verdict = notImplemented;

export const oxfmtBin: () => string = notImplemented;

export const ghLabels: LabelReader = notImplemented;

export const labelsOf: (
  env: PrSizeEnvironment,
  identity: PrIdentity,
  read?: LabelReader,
) => string = notImplemented;

export const isExempt: (labels: string) => boolean = notImplemented;

export const main: (options: PrSizeOptions) => number = notImplemented;

export const runPrSize: (args: readonly string[], env: PrSizeEnvironment, cwd: string) => number =
  notImplemented;
