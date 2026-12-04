import type { SizeException } from './size-exceptions.ts';

export const PR_SIZE_WARN_LINES = 1000;
export const PR_SIZE_MAX_LINES = 2000;
export const DEFAULT_BASE_REF = 'origin/main';
export const GENERATED_ATTRIBUTE = 'linguist-generated';
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const FORMATTER_ONLY_TRAILER = 'Formatter-only';
export const ENV_BASE = 'PR_SIZE_BASE';
export const ENV_PR = 'PR_NUMBER';
export const ENV_QUEUE_REF = 'PR_SIZE_QUEUE_REF';
export const ENV_REPOSITORY = 'GITHUB_REPOSITORY';
export const QUEUE_REMOTE = 'origin';

export type PrSizeEnvironment = Readonly<Record<string, string | undefined>>;

export interface Reconciliation {
  readonly total: number;
  readonly applied: number;
}

export interface PrIdentity {
  readonly pr: number | undefined;
  readonly queue: boolean;
  readonly note: string | undefined;
}

export interface VerdictInput {
  readonly added: number;
  readonly repository: string | undefined;
  readonly pr: number | undefined;
  readonly exceptions: readonly SizeException[];
}

export interface Verdict {
  readonly code: 0 | 1;
  readonly lines: readonly string[];
}

export interface FormatterClaim {
  readonly sha: string;
  readonly raw: ReadonlyMap<string, number>;
  readonly w: ReadonlyMap<string, number>;
  readonly refusedPath: string | undefined;
}

export const countAddedLines: (
  numstat: string,
  generated: ReadonlySet<string>,
) => ReadonlyMap<string, number> = () => {
  throw new Error('not implemented');
};

export const reconcile: (
  raw: ReadonlyMap<string, number>,
  w: ReadonlyMap<string, number>,
  credit: ReadonlyMap<string, number>,
) => Reconciliation = () => {
  throw new Error('not implemented');
};

export const prIdentity: (env: PrSizeEnvironment) => PrIdentity = () => {
  throw new Error('not implemented');
};

export const evaluate: (input: VerdictInput) => Verdict = () => {
  throw new Error('not implemented');
};

export const oxfmtBin: () => string = () => {
  throw new Error('not implemented');
};

export const main: (
  env: PrSizeEnvironment,
  cwd: string,
  exceptions?: readonly SizeException[],
  formatter?: string,
) => Promise<number> = () => {
  throw new Error('not implemented');
};
