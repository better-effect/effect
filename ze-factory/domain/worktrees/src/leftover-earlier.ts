import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import type { RemoveScope } from './leftover-remove.ts';
import type { TidyBound } from './tidy-bound.ts';
import type { TidyShape } from './tidy-slice.ts';
import type { Pruned } from './worktree-plan.ts';

export interface EarlierRule {
  readonly isQuiet: (owner: string) => Op<boolean>;
}
export interface EarlierPrune extends TidyShape {
  readonly rule: EarlierRule;
  readonly keep: ReadonlySet<string>;
  readonly bound?: TidyBound | undefined;
}
export interface EarlierEnd {
  readonly judged: readonly string[];
  readonly pruned: readonly Pruned[];
}

export const earlierOwnerOf: (owner: string, mark: string | undefined) => string | undefined =
  notImplemented;
export const pruneEarlier: (
  git: GitPort,
  scope: RemoveScope,
  input: EarlierPrune,
) => Op<EarlierEnd> = notImplemented;
