import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { MAIN_REF } from './worktree-plan.ts';

export interface MergedMain {
  readonly sha: string;
  readonly commits: number;
}

function atRest(git: GitPort, path: string): Op<boolean> {
  return op('merge-clean-main-at-rest')(async (ctx) => {
    const dirty = await ctx.use(attemptGit(git.status(path)));
    if (!dirty.ok || dirty.value.length > 0) return false;
    const going = await ctx.use(attemptGit(git.operationIn(path)));
    return going.ok && going.value === undefined;
  });
}

function mergeCommitOf(git: GitPort, path: string, base: string): Op<string | undefined> {
  return op('merge-clean-main-commit')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(path)));
    if (!head.ok) return undefined;
    const message = `Merge remote-tracking branch '${base}'`;
    const made = await ctx.use(attemptGit(git.mergedCommit(head.value, base, message)));
    return made.ok && made.value.conflicts.length === 0 ? made.value.sha : undefined;
  });
}

export function mergeCleanMain(
  git: GitPort,
  input: { readonly path: string; readonly base: string; readonly behind: number | undefined },
): Op<MergedMain | undefined> {
  const { path, base, behind } = input;
  return op('merge-clean-main')(async (ctx) => {
    if (behind === undefined || behind === 0) return undefined;
    if (!(await ctx.use(atRest(git, path)))) return undefined;
    const sha = await ctx.use(mergeCommitOf(git, path, base));
    if (sha === undefined) return undefined;
    const moved = await ctx.use(attemptGit(git.merge(path, sha, 'ff-only')));
    return moved.ok && moved.value === 'merged' ? { sha, commits: behind } : undefined;
  });
}

function noneIn(git: GitPort, path: string, range: string): Op<boolean> {
  return op('no-commit-in-range')(async (ctx) => {
    const count = await ctx.use(attemptGit(git.countCommits(path, range)));
    return count.ok && count.value === 0;
  });
}

interface MergeHead {
  readonly head: string;
  readonly pushed: string;
  readonly main: string;
}

function mergeHeadOf(git: GitPort, path: string): Op<MergeHead | undefined> {
  return op('merge-head')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(path)));
    if (!head.ok) return undefined;
    const parents = await ctx.use(attemptGit(git.parentsOf(path, head.value)));
    if (!parents.ok) return undefined;
    const [pushed, main, ...more] = parents.value;
    return pushed === undefined || main === undefined || more.length > 0
      ? undefined
      : { head: head.value, pushed, main };
  });
}

function isCleanMergeTree(git: GitPort, path: string, merge: MergeHead): Op<boolean> {
  return op('is-clean-merge-tree')(async (ctx) => {
    const clean = await ctx.use(attemptGit(git.mergeCheck(merge.pushed, merge.main)));
    if (!clean.ok || clean.value.kind !== 'clean') return false;
    const own = await ctx.use(
      attemptGit(git.diff(path, `${clean.value.tree}..${merge.head}`, true)),
    );
    return own.ok && own.value.trim() === '';
  });
}

export function headIsOnlyMainMerge(
  git: GitPort,
  input: { readonly path: string; readonly branch: string },
): Op<boolean> {
  const { path, branch } = input;
  return op('head-is-only-main-merge')(async (ctx) => {
    const merge = await ctx.use(mergeHeadOf(git, path));
    if (merge === undefined) return false;
    if (!(await ctx.use(noneIn(git, path, `origin/${branch}..${merge.pushed}`)))) return false;
    if (!(await ctx.use(noneIn(git, path, `${MAIN_REF}..${merge.main}`)))) return false;
    return ctx.use(isCleanMergeTree(git, path, merge));
  });
}
