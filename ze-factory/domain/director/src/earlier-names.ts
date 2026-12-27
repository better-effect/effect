import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { DirectorConfig, StateError } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import type { EarlierRule, StandingOf } from '@better-effect/zf-worktrees';
import { DAY_MS } from './housekeeping.ts';

export const EARLIER_QUIET_MS: number = 2 * DAY_MS;

export interface EarlierNamesInput {
  readonly files: Pick<RunFiles, 'list'>;
  readonly roots: readonly string[];
  readonly now: () => number;
}
export interface ForeignInput {
  readonly owner: string;
  readonly instance: string;
  readonly standing: StandingOf;
  readonly earlier: EarlierRule | undefined;
  readonly read: (admin: string) => Op<string | undefined, StateError>;
}

export const runRootsOf: (
  commonDir: string,
  config: Pick<DirectorConfig, 'scratchFolder' | 'earlierScratchFolders'>,
) => readonly string[] = notImplemented;
export const earlierRuleOf: (input: EarlierNamesInput) => EarlierRule = notImplemented;
export const heldQuietOf: (rule: EarlierRule, now: () => number) => EarlierRule = notImplemented;
export const foreignOf: (input: ForeignInput, admin: string) => Op<string | undefined, StateError> =
  notImplemented;
