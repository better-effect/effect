import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort, MergedCommit } from '@better-effect/zf-ports';

export interface MergedMain {
  readonly sha: string;
  readonly commits: number;
}
export type MergeTry =
  | { readonly kind: 'merged'; readonly merged: MergedMain }
  | { readonly kind: 'conflict'; readonly files: readonly string[] }
  | { readonly kind: 'none' };

const NOT_MADE: MergeTry = Object.freeze({ kind: 'none' });

function atRest(git: GitPort, path: string): Op<boolean> {
  return op('merge-clean-main-at-rest')(async (ctx) => {
    const going = await ctx.use(attemptGit(git.operationIn(path)));
    return going.ok && going.value === undefined;
  });
}

function mergeCommitOf(git: GitPort, path: string, base: string): Op<MergedCommit | undefined> {
  return op('merge-clean-main-commit')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(path)));
    if (!head.ok) return undefined;
    const message = `Merge remote-tracking branch '${base}'`;
    const made = await ctx.use(attemptGit(git.mergedCommit(head.value, base, message)));
    return made.ok ? made.value : undefined;
  });
}

export interface MergeInput {
  readonly path: string;
  readonly base: string;
  readonly behind: number | undefined;
}

export function tryMerge(git: GitPort, input: MergeInput): Op<MergeTry> {
  const { path, base, behind } = input;
  return op('try-merge')(async (ctx) => {
    if (behind === undefined || behind === 0) return NOT_MADE;
    if (!(await ctx.use(atRest(git, path)))) return NOT_MADE;
    const made = await ctx.use(mergeCommitOf(git, path, base));
    if (made === undefined) return NOT_MADE;
    if (made.conflicts.length > 0) return { kind: 'conflict', files: made.conflicts };
    const moved = await ctx.use(attemptGit(git.merge(path, made.sha, 'ff-only')));
    return moved.ok && moved.value === 'merged'
      ? { kind: 'merged', merged: { sha: made.sha, commits: behind } }
      : NOT_MADE;
  });
}

export function mergeCleanMain(git: GitPort, input: MergeInput): Op<MergedMain | undefined> {
  return op('merge-clean-main')(async (ctx) => {
    const tried = await ctx.use(tryMerge(git, input));
    return tried.kind === 'merged' ? tried.merged : undefined;
  });
}
