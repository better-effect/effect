import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES, attemptGit } from '@better-effect/zf-model';
import type { StateError, WorkOrder, WorkState } from '@better-effect/zf-model';
import {
  prepareWorktree,
  makeWorktree,
  takenNamesOf,
  recordMerge,
  scratchMergeOf,
  scratchPlan,
  scratchRootOf,
} from '@better-effect/zf-worktrees';
import type { ScratchMerge } from '@better-effect/zf-worktrees';
import { input, SCRATCH_NOTE, askedOf } from './request-kinds.ts';
import type { Gathered, InputRequest, RequestContext, Scratched } from './request-kinds.ts';
import type { Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import type { ScratchBase } from '@better-effect/zf-worktrees';

const CONFLICT_CODES: readonly string[] = Object.freeze(['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD']);

export type ScratchRequest = Extract<InputRequest, { kind: 'scratch-worktree' }>;
export type ScratchContext = Pick<
  RequestContext,
  | 'git'
  | 'exec'
  | 'files'
  | 'lock'
  | 'instance'
  | 'mainClone'
  | 'worktreesFolder'
  | 'nxCacheFolder'
  | 'builtFiles'
  | 'signal'
> & { readonly log?: Log };
export interface ScratchTarget {
  readonly slot?: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly branch: string;
  readonly runId: string;
  readonly runDir: string;
}

export function scratchTargetOf(order: WorkOrder): ScratchTarget {
  return {
    state: order.state,
    issue: order.issue.number,
    branch: order.pull?.branch ?? `issue-${String(order.issue.number)}`,
    runId: order.runId,
    runDir: order.runDir,
  };
}

function conflictsOf(lines: readonly string[]): readonly string[] {
  return lines
    .filter((line) => CONFLICT_CODES.includes(line.slice(0, 2)))
    .map((line) => line.slice(3));
}

export function scratchFailure(reason: string): Scratched {
  return { info: undefined, failed: [reason], stopped: false };
}

function preflight(
  context: ScratchContext,
  base: ScratchBase,
  branch: string,
): Op<string | undefined> {
  return op('scratch-preflight')(async (ctx) => {
    if (base === 'origin/main') return undefined;
    const remote = await ctx.use(attemptGit(context.git.remoteHead(branch)));
    return remote.ok && remote.value !== undefined ? undefined : `no remote branch ${branch}`;
  });
}

interface Merged {
  readonly conflicts: readonly string[];
  readonly started: boolean;
}

function conflictsAfterMerge(context: ScratchContext, path: string, base: ScratchBase): Op<Merged> {
  return op('scratch-merge')(async (ctx) => {
    if (base !== 'issue-branch-merged-with-main') return { conflicts: [], started: false };
    const merged = await ctx.use(
      attemptGit(context.git.merge(path, 'origin/main', 'no-commit-no-ff')),
    );
    if (!merged.ok) return { conflicts: [], started: false };
    if (merged.value !== 'conflict') return { conflicts: [], started: true };
    const status = await ctx.use(attemptGit(context.git.status(path)));
    return { conflicts: status.ok ? conflictsOf(status.value) : [], started: true };
  });
}

export interface ListedScratch {
  readonly path: string;
  readonly base: string;
  readonly conflicts: readonly string[];
  readonly prepared: boolean;
  readonly merge?: ScratchMerge;
}

function listedOf(line: string): ListedScratch | undefined {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { path, base, conflicts, prepared } = parsed.value;
  if (!isString(path) || !isString(base) || !isArray(conflicts) || typeof prepared !== 'boolean') {
    return undefined;
  }
  const merge = scratchMergeOf(parsed.value['merge']);
  return {
    path,
    base,
    conflicts: conflicts.filter(isString),
    prepared,
    ...(merge === undefined ? {} : { merge }),
  };
}

function listedScratches(
  files: RunFiles,
  runDir: string,
): Op<readonly ListedScratch[], StateError> {
  return op<{ errors: StateError }>('listed-scratches')(async (ctx) => {
    const text = await ctx.use(files.readText(`${runDir}/${RUN_FILES.scratchList}`));
    return (text ?? '')
      .split('\n')
      .filter((line) => line !== '')
      .flatMap((line) => listedOf(line) ?? []);
  });
}

function stillUsable(context: ScratchContext, listed: ListedScratch): Op<boolean> {
  return op('scratch-still-usable')(async (ctx) => {
    if (listed.base === 'issue-branch-merged-with-main') return true;
    const status = await ctx.use(attemptGit(context.git.status(listed.path)));
    return status.ok && status.value.length === 0;
  });
}

function reusable(
  context: ScratchContext,
  runDir: string,
  base: ScratchBase,
): Op<ListedScratch | undefined, StateError> {
  return op<{ errors: StateError }>('scratch-reusable')(async (ctx) => {
    const listed = await ctx.use(listedScratches(context.files, runDir));
    const same = listed.findLast((entry) => entry.base === base);
    if (same === undefined) return undefined;
    return (await ctx.use(stillUsable(context, same))) ? same : undefined;
  });
}

export function listScratch(
  files: RunFiles,
  runDir: string,
  info: ListedScratch,
): Op<void, StateError> {
  return files.appendText(`${runDir}/${RUN_FILES.scratchList}`, `${JSON.stringify(info)}\n`);
}

function noRecord(): Op<void, StateError> {
  return op<{ errors: StateError }>('scratch-no-record')(async () => Promise.resolve());
}

export function scratchOf(
  context: ScratchContext,
  target: ScratchTarget,
  base: ScratchBase,
): Op<Scratched, StateError> {
  const { branch } = target;
  const root = scratchRootOf(context.mainClone, context.worktreesFolder, target.runId);
  return op<{ errors: StateError }>('scratch-worktree')(async (ctx) => {
    const problem = await ctx.use(preflight(context, base, branch));
    if (problem !== undefined) return scratchFailure(problem);
    const same = await ctx.use(reusable(context, target.runDir, base));
    if (same !== undefined) return { info: same, failed: [], stopped: false };
    const taken = await ctx.use(
      recover(takenNamesOf(context.git, context.files, root), {
        GitError: (): ReadonlySet<string> => new Set<string>(),
        StateError: (): ReadonlySet<string> => new Set<string>(),
      }),
    );
    const made = await ctx.use(
      makeWorktree(context.git, context.lock, {
        plan: scratchPlan({
          state: target.state,
          issue: target.issue,
          branch,
          base,
          taken,
          root,
        }),
        runId: target.runId,
        instance: context.instance,
        scratch: true,
        record: noRecord,
      }),
    );
    if (made.kind !== 'made')
      return scratchFailure(made.kind === 'failed' ? made.detail : 'no scratch worktree');
    return ctx.use(readyScratch(context, target, { path: made.record.path, base }));
  });
}

function readyScratch(
  context: ScratchContext,
  target: ScratchTarget,
  input: { readonly path: string; readonly base: ScratchBase },
): Op<Scratched, StateError> {
  const { path, base } = input;
  return op<{ errors: StateError }>('scratch-ready')(async (ctx) => {
    const { conflicts, started } = await ctx.use(conflictsAfterMerge(context, path, base));
    const prepared =
      conflicts.length > 0
        ? undefined
        : await ctx.use(
            prepareWorktree(context.exec, context.files, {
              worktree: path,
              mainClone: context.mainClone,
              nxCacheFolder: context.nxCacheFolder,
              runDir: target.runDir,
              signal: context.signal,
            }),
          );
    if (prepared?.kind === 'stopped') return { info: undefined, failed: [], stopped: true };
    if (prepared?.kind === 'failed') {
      return {
        info: undefined,
        failed: [`${prepared.cause}; see ${prepared.log}`],
        stopped: false,
      };
    }
    const merge = started ? await ctx.use(recordMerge(context.git, path)) : undefined;
    const info: ListedScratch = {
      path,
      base,
      conflicts,
      prepared: prepared !== undefined,
      ...(merge === undefined ? {} : { merge }),
    };
    await ctx.use(listScratch(context.files, target.runDir, info));
    return { info, failed: [], stopped: false };
  });
}

export function scratchGathered(request: ScratchRequest, scratched: Scratched): Gathered {
  const reason = scratched.failed[0];
  if (reason === undefined) return { files: [], failed: [] };
  return {
    files: [input(SCRATCH_NOTE, 'Why the scratch worktree was not made.', `${reason}\n`)],
    failed: [{ asked: askedOf(request), file: SCRATCH_NOTE }],
  };
}
