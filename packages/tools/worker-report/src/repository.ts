import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  gitRun,
  inspectMain,
  inspectOne,
  listedWorktrees,
  mainCloneOf,
  remoteBranchesOf,
} from './airlocks/git.ts';
import type { GitRun, ListedWorktree, RepositoryFacts, Worktree } from './model.ts';

export const INSPECT_CONCURRENCY = 8;

export function inspectWorktrees(
  listed: readonly ListedWorktree[],
  run: GitRun = gitRun,
): Op<readonly Worktree[]> {
  return op('inspect-worktrees')(async (ctx) => {
    const found = await ctx.use(
      all(
        listed.map((worktree) => op('inspect-worktree')(async () => inspectOne(worktree, run))),
        { concurrency: INSPECT_CONCURRENCY },
      ),
    );
    return found.filter((worktree) => worktree !== undefined);
  });
}

export function repositoryFacts(cwd: string, run: GitRun = gitRun): Op<RepositoryFacts> {
  return op('repository-facts')(async () => {
    const clone = await mainCloneOf(cwd, run);
    if (clone === undefined) {
      return { clone, listed: undefined, remoteBranches: undefined, mainClone: undefined };
    }
    const [listed, remoteBranches, mainClone] = await Promise.all([
      listedWorktrees(clone, run),
      remoteBranchesOf(clone, run),
      inspectMain(clone, run),
    ]);
    return { clone, listed, remoteBranches, mainClone };
  });
}
