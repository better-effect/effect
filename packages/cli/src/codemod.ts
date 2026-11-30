/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { ESLint } from 'eslint';
import type { Ports } from './ports.ts';
import type { SiteDraft } from './types.ts';

/** Upper bound of fix passes when the caller gives none. */
export const DEFAULT_MAX_PASSES = 10;

/** Options of one codemod run. Paths are relative to `cwd` and use `/`. */
export interface CodemodOptions {
  readonly cwd: string;
  readonly files: readonly string[];
  /** Keep only the files matching this glob (`--only`). */
  readonly only?: string;
  readonly maxPasses?: number;
  /** Per-rule options, keyed by rule name without the plugin prefix. */
  readonly ruleOptions?: Readonly<Record<string, unknown>>;
  /** Plugin whose `migrate-*` rules run at `error`; defaults to `@better-effect/lint`. */
  readonly plugin?: ESLint.Plugin;
}

/** A file the codemod could not write. */
export interface CodemodWriteError {
  readonly file: string;
  readonly message: string;
}

/** Outcome of a codemod run. */
export interface CodemodResult {
  /** Number of passes that ran (the last one may have changed nothing). */
  readonly passes: number;
  readonly changedFiles: readonly string[];
  readonly residual: readonly SiteDraft[];
  readonly maxPassesReached: boolean;
  readonly errors: readonly CodemodWriteError[];
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Runs the migrate rules with `fix: true` to a fixpoint and writes every changed file atomically through `ports.fs`. */
export function runCodemod(_options: CodemodOptions, _ports: Ports): Promise<CodemodResult> {
  return notImplemented();
}
