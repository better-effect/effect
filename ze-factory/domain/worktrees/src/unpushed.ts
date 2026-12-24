import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { MAIN_REF } from './worktree-plan.ts';

export type Unpushed =
  | { readonly ok: true; readonly count: number }
  | { readonly ok: false; readonly detail: string };

export function unpushedCount(
  git: GitPort,
  input: { readonly path: string; readonly branch: string },
): Op<Unpushed> {
  const { path, branch } = input;
  return op('unpushed-count')(async (ctx) => {
    const tracking = await ctx.use(attemptGit(git.revParse(`refs/remotes/origin/${branch}`, path)));
    if (!tracking.ok) return { ok: false, detail: tracking.detail };
    const base = tracking.value === undefined ? MAIN_REF : `origin/${branch}`;
    const counted = await ctx.use(attemptGit(git.countCommits(path, `${base}..HEAD`)));
    return counted.ok ? { ok: true, count: counted.value } : { ok: false, detail: counted.detail };
  });
}
