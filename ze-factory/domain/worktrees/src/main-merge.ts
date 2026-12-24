import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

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
