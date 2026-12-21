import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError, RunRecord } from '@better-effect/zf-model';
import type { FinishDeps } from './finish-types.ts';
import {
  inspectWork,
  isBuildDaemon,
  scratchRootOf,
  stopBuildDaemons,
  workIgnored,
} from '@better-effect/zf-worktrees';
import type { WorktreeMode } from './finish-state.ts';

export type WorktreeEnd =
  | { readonly path: string; readonly kind: 'removed' | 'gone' }
  | { readonly path: string; readonly kind: 'kept'; readonly why: string };

function pathsOf(d: FinishDeps, run: RunRecord, listed: readonly string[]): readonly string[] {
  const own = run.worktree === null ? [] : [run.worktree.path];
  const scratchRoot = `${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/`;
  return [...own, ...listed.filter((path) => path.startsWith(scratchRoot))];
}

function processReason(d: FinishDeps, path: string): Op<string | undefined> {
  return op('worktree-process-reason')(async (ctx) => {
    await ctx.use(stopBuildDaemons(d.git, d.exec, path));
    const processes = await ctx.use(attempt(d.git.processesIn(path)));
    const left =
      processes.kind === 'ok'
        ? processes.value.filter((entry) => !isBuildDaemon(entry.command, path))
        : [];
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

function workReason(d: FinishDeps, run: RunRecord, path: string): Op<string | undefined> {
  return op('worktree-work-reason')(async (ctx) => {
    const branch = `issue-${String(run.issue)}`;
    const remote = await ctx.use(attempt(d.git.remoteHead(branch)));
    if (remote.kind !== 'ok') return 'the remote branch could not be read';
    const work = await ctx.use(
      inspectWork(d.git, { path, branch, remote: remote.value !== undefined }),
    );
    if (work.kind === 'unknown') return `it could not be inspected: ${work.detail}`;
    if (work.dirty.length > 0) return `${String(work.dirty.length)} files are not committed`;
    if (work.ignored.length > 0)
      return `${String(work.ignored.length)} ignored files are not committed`;
    return work.own > 0 ? 'commits are not pushed' : undefined;
  });
}

function ignoredReason(d: FinishDeps, path: string): Op<string | undefined> {
  return op('worktree-ignored-reason')(async (ctx) => {
    const ignored = await ctx.use(attempt(d.git.ignored(path)));
    if (ignored.kind !== 'ok') return 'the ignored files could not be listed';
    const work = workIgnored(ignored.value);
    return work.length > 0 ? `${String(work.length)} ignored files are not committed` : undefined;
  });
}

function keptReason(
  d: FinishDeps,
  run: RunRecord,
  path: string,
  mode: Exclude<WorktreeMode, 'keep'>,
): Op<string | undefined> {
  return op('worktree-kept-reason')(async (ctx) => {
    const process = await ctx.use(processReason(d, path));
    if (process !== undefined) return process;
    if (run.worktree?.path !== path) return undefined;
    const status = await ctx.use(attempt(d.git.status(path)));
    if (status.kind === 'ok' && status.value.length > 0) {
      return `${String(status.value.length)} files are not committed`;
    }
    if (mode === 'remove-unless-work') return ctx.use(workReason(d, run, path));
    const ignored = await ctx.use(ignoredReason(d, path));
    if (ignored !== undefined) return ignored;
    return mode === 'remove-when-clean' ? ctx.use(unpushedReason(d, run, path)) : undefined;
  });
}

function removeOne(
  d: FinishDeps,
  run: RunRecord,
  path: string,
  mode: Exclude<WorktreeMode, 'keep'>,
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
  mode: Exclude<WorktreeMode, 'keep'>,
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
