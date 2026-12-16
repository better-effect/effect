import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitRun, ListedWorktree, RepositoryFacts, Worktree } from './model.ts';

export const INSPECT_CONCURRENCY = 8;

export const inspectWorktrees: (
  listed: readonly ListedWorktree[],
  run?: GitRun,
) => Op<readonly Worktree[]> = notImplemented;

export const repositoryFacts: (cwd: string, run?: GitRun) => Op<RepositoryFacts> = notImplemented;
