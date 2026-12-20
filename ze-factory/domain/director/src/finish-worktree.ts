import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { FinishDeps } from './finish-types.ts';
import type { RunRecord } from '@better-effect/zf-model/internal/model.ts';
import { scratchRootOf } from '@better-effect/zf-worktrees/internal/worktree-plan.ts';

export type WorktreeEnd =
  | { readonly path: string; readonly kind: 'removed' | 'gone' }
  | { readonly path: string; readonly kind: 'kept'; readonly why: string };

const DAEMON = Object.freeze(/nx.*daemon|daemon.*nx/u);

function pathsOf(d: FinishDeps, run: RunRecord, listed: readonly string[]): readonly string[] {
  const own = run.worktree === null ? [] : [run.worktree.path];
  const scratchRoot = `${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/`;
  return [...own, ...listed.filter((path) => path.startsWith(scratchRoot))];
}

function stopDaemon(d: FinishDeps, path: string): Op<void> {
  return op('stop-nx-daemon')(async (ctx) => {
    await ctx.use(
      attempt(
        d.exec({ command: 'pnpm', args: ['nx', 'daemon', '--stop'], cwd: path, timeout: 60_000 }),
      ),
    );
  });
}

function processReason(d: FinishDeps, path: string): Op<string | undefined> {
  return op('worktree-process-reason')(async (ctx) => {
    await ctx.use(stopDaemon(d, path));
    const processes = await ctx.use(attempt(d.git.processesIn(path)));
    const left =
      processes.kind === 'ok' ? processes.value.filter((entry) => !DAEMON.test(entry.command)) : [];
    const first = left[0];
    return first === undefined
      ? undefined
      : `process ${String(first.pid)} ${first.command} still works in it`;
  });
}

function unpushedReason(d: FinishDeps, run: RunRecord, path: string): Op<string | undefined> {
  return op('worktree-unpushed-reason')(async (ctx) => {
    const head = await ctx.use(attempt(d.git.head(path)));
    const remote = await ctx.use(attempt(d.git.remoteHead(`issue-${String(run.issue)}`)));
    const commits = await ctx.use(attempt(d.git.countCommits(path, 'origin/main..HEAD')));
    const unpushed =
      commits.kind === 'ok' &&
      commits.value > 0 &&
      head.kind === 'ok' &&
      remote.kind === 'ok' &&
      remote.value !== head.value;
    return unpushed ? 'commits are not pushed' : undefined;
  });
}

function keptReason(
  d: FinishDeps,
  run: RunRecord,
  path: string,
  mode: string,
): Op<string | undefined> {
  return op('worktree-kept-reason')(async (ctx) => {
    const process = await ctx.use(processReason(d, path));
    if (process !== undefined) return process;
    if (run.worktree?.path !== path) return undefined;
    const status = await ctx.use(attempt(d.git.status(path)));
    if (status.kind === 'ok' && status.value.length > 0) {
      return `${String(status.value.length)} files are not committed`;
    }
    return mode === 'remove-when-clean' ? ctx.use(unpushedReason(d, run, path)) : undefined;
  });
}

function removeOne(
  d: FinishDeps,
  run: RunRecord,
  path: string,
  mode: 'remove' | 'remove-when-clean',
): Op<WorktreeEnd, StateError> {
  return op<{ errors: StateError }>('remove-worktree-one')(async (ctx) => {
    const listed = await ctx.use(attempt(d.git.worktrees()));
    if (listed.kind === 'ok' && !listed.value.some((entry) => entry.path === path)) {
      return { path, kind: 'gone' };
    }
    const mark = await ctx.use(attempt(d.git.readWorktreeMark(path)));
    if (mark.kind === 'ok' && mark.value !== undefined && mark.value !== run.runId) {
      return { path, kind: 'kept', why: 'it belongs to another run' };
    }
    const why = await ctx.use(keptReason(d, run, path, mode));
    if (why !== undefined) return { path, kind: 'kept', why };
    const scratch = run.worktree?.path !== path;
    const removed = await ctx.use(attempt(d.git.removeWorktree(path, scratch)));
    return removed.kind === 'ok'
      ? { path, kind: 'removed' }
      : { path, kind: 'kept', why: removed.error.message };
  });
}

export function removeWorktree(
  d: FinishDeps,
  run: RunRecord,
  mode: 'remove' | 'remove-when-clean',
): Op<readonly WorktreeEnd[], StateError> {
  return op<{ errors: StateError }>('remove-worktrees')(async (ctx) => {
    const listed = await ctx.use(attempt(d.git.worktrees()));
    const paths = pathsOf(
      d,
      run,
      listed.kind === 'ok' ? listed.value.map((entry) => entry.path) : [],
    );
    const ends: WorktreeEnd[] = [];
    for (const path of paths) ends.push(await ctx.use(removeOne(d, run, path, mode)));
    return ends;
  });
}
