import { notImplemented } from '@better-effect/kernel';
import type { JSONValue } from '@better-effect/zf-model';
import type { TidyNote } from '@better-effect/zf-worktrees';
import type { CleanupReport } from './worktree-cleanup.ts';

export type Cause = Readonly<Record<string, JSONValue>>;

export const cleanupCausesOf: (
  known: ReadonlyMap<string, TidyNote>,
  report: Pick<CleanupReport, 'keptRecent' | 'waiting' | 'live'>,
) => Readonly<Record<string, Cause>> = notImplemented;
