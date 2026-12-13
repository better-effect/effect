import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { PlanBaseError } from './repository.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'plan-base-check:';
export const GUIDE = 'ai-sdlc/common-knowledge/planning/plan-sections.md';
export const USAGE =
  'usage: plan-base-check (--file <path> | --issue <n>) [--repo <owner/name>] [--cwd <dir>]';

export type PlanInput =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'issue'; readonly number: number; readonly repository: string };

export interface Options {
  readonly input: PlanInput;
  readonly cwd: string;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export type PlanSource = (options: Options) => SyncResult<string, PlanBaseError>;

export const SOURCE: PlanSource = notImplemented;

export const parseOptions: (args: readonly string[]) => Options | undefined = notImplemented;

export const run: (args: readonly string[], source?: PlanSource) => Outcome = notImplemented;
