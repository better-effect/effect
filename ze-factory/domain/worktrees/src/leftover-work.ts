import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { workIgnored } from './ignored.ts';
import { MAIN_REF } from './worktree-plan.ts';

export type WorkRead =
  | { readonly kind: 'unknown'; readonly detail: string }
  | {
      readonly kind: 'read';
      readonly head: string;
      readonly dirty: readonly string[];
      readonly ignored: readonly string[];
      readonly own: number;
      readonly behind: number;
      readonly log: readonly string[];
    };

export function holdsWork(work: Extract<WorkRead, { kind: 'read' }>): boolean {
  return work.dirty.length > 0 || work.ignored.length > 0 || work.own > 0;
}

function unknown(detail: string): WorkRead {
  return { kind: 'unknown', detail };
}

type Counted =
  | { readonly ok: true; readonly ahead: number; readonly own: number; readonly behind: number }
  | { readonly ok: false; readonly detail: string };

function countsOf(
  git: GitPort,
  input: { readonly path: string; readonly branch: string; readonly remote: boolean },
): Op<Counted> {
  const { path, branch, remote } = input;
  return op('count-work')(async (ctx) => {
    const ahead = await ctx.use(attemptGit(git.countCommits(path, `${MAIN_REF}..HEAD`)));
    if (!ahead.ok) return ahead;
    if (!remote) return { ok: true, ahead: ahead.value, own: ahead.value, behind: 0 };
    const unpushed = await ctx.use(attemptGit(git.countCommits(path, `origin/${branch}..HEAD`)));
    const behind = await ctx.use(attemptGit(git.countCommits(path, `HEAD..origin/${branch}`)));
    if (!unpushed.ok) return unpushed;
    if (!behind.ok) return behind;
    const own = ahead.value > 0 ? unpushed.value : 0;
    return { ok: true, ahead: ahead.value, own, behind: behind.value };
  });
}

export function inspectWork(
  git: GitPort,
  input: { readonly path: string; readonly branch: string; readonly remote: boolean },
): Op<WorkRead> {
  const { path } = input;
  return op('inspect-work')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(path)));
    const dirty = await ctx.use(attemptGit(git.status(path)));
    const ignored = await ctx.use(attemptGit(git.ignored(path)));
    const counts = await ctx.use(countsOf(git, input));
    const log = await ctx.use(attemptGit(git.log(path, `${MAIN_REF}..HEAD`)));
    if (!head.ok) return unknown(head.detail);
    if (!dirty.ok) return unknown(dirty.detail);
    if (!ignored.ok) return unknown(ignored.detail);
    if (!counts.ok) return unknown(counts.detail);
    if (!log.ok) return unknown(log.detail);
    return {
      kind: 'read',
      head: head.value,
      dirty: dirty.value,
      ignored: workIgnored(ignored.value),
      own: counts.own,
      behind: counts.behind,
      log: log.value,
    };
  });
}
