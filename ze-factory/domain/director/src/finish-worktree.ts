import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, RUN_FILES, valueOp } from '@better-effect/zf-model';
import type { StateError, RunRecord } from '@better-effect/zf-model';
import { parseJson } from '@better-effect/tools-io';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { runFilesOf } from '@better-effect/zf-state';
import type { FinishDeps } from './finish-types.ts';
import { patchSinkOf } from './scratch-patch-sink.ts';
import {
  ROOM_FOLDER,
  endRunnerMerge,
  inspectWork,
  isBuildDaemon,
  nestedGitReason,
  operationReason,
  saveThenRemoveScratch,
  scratchMergeOf,
  scratchRootOf,
  stopBuildDaemons,
  workIgnored,
} from '@better-effect/zf-worktrees';
import type { ScratchMerge } from '@better-effect/zf-worktrees';
import type { WorktreeMode } from './finish-state.ts';

export type WorktreeEnd =
  | { readonly path: string; readonly kind: 'removed' | 'gone' }
  | { readonly path: string; readonly kind: 'kept'; readonly why: string };

function branchOf(run: RunRecord): string {
  return run.worktree?.branch ?? `issue-${String(run.issue)}`;
}

function pathsOf(d: FinishDeps, run: RunRecord, listed: readonly string[]): readonly string[] {
  const own = run.worktree === null ? [] : [run.worktree.path];
  const scratchRoot = `${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/`;
  return [...own, ...listed.filter((path) => path.startsWith(scratchRoot))];
}

function processReason(d: FinishDeps, path: string): Op<string | undefined> {
  return op('worktree-process-reason')(async (ctx) => {
    await ctx.use(stopBuildDaemons(d.git, d.exec, path));
    const processes = await ctx.use(attempt(d.git.processesIn(path)));
    if (processes.kind !== 'ok') return 'the processes could not be listed';
    const first = processes.value.find((entry) => !isBuildDaemon(entry.command, path));
    return first === undefined
      ? undefined
      : `process ${String(first.pid)} ${first.command} still works in it`;
  });
}

function unpushedReason(d: FinishDeps, run: RunRecord, path: string): Op<string | undefined> {
  return op('worktree-unpushed-reason')(async (ctx) => {
    const head = await ctx.use(attempt(d.git.head(path)));
    const remote = await ctx.use(attempt(d.git.remoteHead(branchOf(run))));
    const commits = await ctx.use(attempt(d.git.countCommits(path, 'origin/main..HEAD')));
    if (head.kind !== 'ok' || remote.kind !== 'ok' || commits.kind !== 'ok') {
      return 'the commits could not be counted';
    }
    return commits.value > 0 && remote.value !== head.value ? 'commits are not pushed' : undefined;
  });
}

function workReason(d: FinishDeps, run: RunRecord, path: string): Op<string | undefined> {
  return op('worktree-work-reason')(async (ctx) => {
    const branch = branchOf(run);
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

function statusReason(d: FinishDeps, path: string): Op<string | undefined> {
  return op('worktree-status-reason')(async (ctx) => {
    const status = await ctx.use(attempt(d.git.status(path)));
    if (status.kind !== 'ok') return 'the changed files could not be listed';
    return status.value.length > 0
      ? `${String(status.value.length)} files are not committed`
      : undefined;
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

function commitsReason(
  d: FinishDeps,
  run: RunRecord,
  path: string,
  mode: Exclude<WorktreeMode, 'keep'>,
): Op<string | undefined> {
  if (run.worktree?.path !== path || mode === 'remove-when-clean') {
    return unpushedReason(d, run, path);
  }
  return mode === 'remove-unless-work'
    ? workReason(d, run, path)
    : op('worktree-no-commit-check')(async () => Promise.resolve(undefined));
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
    const operation = await ctx.use(operationReason(d.git, path));
    if (operation !== undefined) return operation;
    const status = await ctx.use(statusReason(d, path));
    if (status !== undefined) return status;
    const ignored = await ctx.use(ignoredReason(d, path));
    if (ignored !== undefined) return ignored;
    const nested = await ctx.use(nestedGitReason(d.git, path));
    if (nested !== undefined) return nested;
    return ctx.use(commitsReason(d, run, path, mode));
  });
}

function markReason(d: FinishDeps, run: RunRecord, path: string): Op<string | undefined> {
  return op('worktree-mark-reason')(async (ctx) => {
    const mark = await ctx.use(attempt(d.git.readWorktreeMark(path)));
    if (mark.kind !== 'ok') return 'its mark could not be read';
    if (mark.value === undefined) return 'it has no mark of this run';
    return mark.value === run.runId ? undefined : 'it belongs to another run';
  });
}

interface Listed {
  readonly path: string;
  readonly merge: ScratchMerge | undefined;
}

function listedEntries(d: FinishDeps, run: RunRecord): Op<readonly Listed[]> {
  return op('worktree-listed-entries')(async (ctx) => {
    const text = await ctx.use(attempt(d.readText(`${run.runDir}/${RUN_FILES.scratchList}`)));
    const lines = text.kind === 'ok' ? (text.value ?? '').split('\n') : [];
    return lines.flatMap((line): readonly Listed[] => {
      const parsed = parseJson(line);
      if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
      const listed = parsed.value['path'];
      return isString(listed) && listed !== ''
        ? [{ path: listed, merge: scratchMergeOf(parsed.value['merge']) }]
        : [];
    });
  });
}

function listedScratches(d: FinishDeps, run: RunRecord): Op<readonly string[]> {
  return op('worktree-listed-scratches')(async (ctx) =>
    (await ctx.use(listedEntries(d, run))).map((entry) => entry.path),
  );
}

function scratchEligible(d: FinishDeps, run: RunRecord, path: string): Op<boolean> {
  return op('worktree-scratch-eligible')(async (ctx) => {
    const root = `${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/`;
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (!path.startsWith(root) || name === ROOM_FOLDER || run.worktree?.path === path) return false;
    if (!(await ctx.use(listedScratches(d, run))).includes(path)) return false;
    const trees = await ctx.use(attempt(d.git.worktrees()));
    const entry = trees.kind === 'ok' ? trees.value.find((tree) => tree.path === path) : undefined;
    return entry !== undefined && entry.branch === undefined;
  });
}

function scratchOnlyDirty(d: FinishDeps, run: RunRecord, path: string): Op<boolean> {
  return op('worktree-scratch-only-dirty')(async (ctx) => {
    if (!(await ctx.use(scratchEligible(d, run, path)))) return false;
    for (const reason of [
      processReason(d, path),
      ignoredReason(d, path),
      unpushedReason(d, run, path),
    ]) {
      if ((await ctx.use(reason)) !== undefined) return false;
    }
    return (await ctx.use(statusReason(d, path))) !== undefined;
  });
}

function runnerMergeEnded(d: FinishDeps, run: RunRecord, path: string): Op<void> {
  return op('worktree-runner-merge-ended')(async (ctx) => {
    const merge = (await ctx.use(listedEntries(d, run))).find(
      (entry) => entry.path === path,
    )?.merge;
    if (merge === undefined || !(await ctx.use(scratchEligible(d, run, path)))) return;
    if ((await ctx.use(processReason(d, path))) !== undefined) return;
    const ended = await ctx.use(endRunnerMerge(d.git, { path, merge, lock: d.gitLock }));
    if (ended.kind === 'aborted') {
      d.log.event({ event: 'scratch-merge-aborted', detail: { path, mergeHead: ended.mergeHead } });
    }
    if (ended.kind === 'kept') {
      d.log.event({ event: 'scratch-merge-kept', detail: { path, reason: ended.reason } });
    }
  });
}

function savedScratch(d: FinishDeps, run: RunRecord, path: string): Op<WorktreeEnd | undefined> {
  return op('worktree-saved-scratch')(async (ctx) => {
    if (!(await ctx.use(scratchOnlyDirty(d, run, path)))) return undefined;
    const name = path.slice(path.lastIndexOf('/') + 1);
    const saved = await ctx.use(
      saveThenRemoveScratch(d.git, {
        path,
        name,
        lock: d.gitLock,
        sink: patchSinkOf(runFilesOf(d.files), valueOp(run.runDir)),
      }),
    );
    if (saved.kind === 'removed') {
      d.log.event({
        event: 'scratch-patch-saved',
        detail: { path, patch: saved.patch, base: saved.base },
      });
      return { path, kind: 'removed' };
    }
    return { path, kind: 'kept', why: saved.reason };
  });
}

function endOfOne(
  d: FinishDeps,
  run: RunRecord,
  path: string,
  mode: Exclude<WorktreeMode, 'keep'>,
): Op<WorktreeEnd, StateError> {
  return op<{ errors: StateError }>('remove-worktree-end')(async (ctx) => {
    const listed = await ctx.use(attempt(d.git.worktrees()));
    if (listed.kind === 'ok' && !listed.value.some((entry) => entry.path === path)) {
      return { path, kind: 'gone' };
    }
    const marked = await ctx.use(markReason(d, run, path));
    if (marked !== undefined) return { path, kind: 'kept', why: marked };
    await ctx.use(runnerMergeEnded(d, run, path));
    const why = await ctx.use(keptReason(d, run, path, mode));
    if (why !== undefined) {
      const saved = await ctx.use(savedScratch(d, run, path));
      return saved ?? { path, kind: 'kept', why };
    }
    const removed = await ctx.use(attempt(d.git.removeWorktree(path, false)));
    return removed.kind === 'ok'
      ? { path, kind: 'removed' }
      : { path, kind: 'kept', why: removed.error.message };
  });
}

function isScratchOf(d: FinishDeps, run: RunRecord, path: string): boolean {
  return path.startsWith(`${scratchRootOf(d.mainClone, d.worktreesFolder, run.runId)}/`);
}

function removeOne(
  d: FinishDeps,
  run: RunRecord,
  path: string,
  mode: Exclude<WorktreeMode, 'keep'>,
): Op<WorktreeEnd, StateError> {
  return op<{ errors: StateError }>('remove-worktree-one')(async (ctx) => {
    const end = await ctx.use(endOfOne(d, run, path, mode));
    if (end.kind === 'kept' && isScratchOf(d, run, path)) {
      d.log.event({ event: 'scratch-kept', detail: { path, reason: end.why } });
    }
    return end;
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

export function endScratches(
  d: FinishDeps,
  run: RunRecord,
  kept?: string,
): Op<readonly WorktreeEnd[], StateError> {
  return op<{ errors: StateError }>('end-scratches')(async (ctx) => {
    const listed = await ctx.use(attempt(d.git.worktrees()));
    const trees = listed.kind === 'ok' ? listed.value.map((entry) => entry.path) : [];
    const mine = await ctx.use(listedScratches(d, run));
    const ends: WorktreeEnd[] = [];
    for (const path of mine.filter((each) => trees.includes(each) && isScratchOf(d, run, each))) {
      if (kept === undefined) {
        ends.push(await ctx.use(removeOne(d, run, path, 'remove-when-clean')));
        continue;
      }
      d.log.event({ event: 'scratch-kept', detail: { path, reason: kept } });
      ends.push({ path, kind: 'kept', why: kept });
    }
    return ends;
  });
}
