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
  scratchPlan,
  scratchRootOf,
  shaOfBase,
} from '@better-effect/zf-worktrees';
import { input, SCRATCH_NOTE, askedOf } from './request-kinds.ts';
import type { Gathered, InputRequest, RequestContext, Scratched } from './request-kinds.ts';
import type { Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { RUNNER_FILE_MAX } from './result-files.ts';
import type { PoolNote, ScratchBase, WorktreeMade } from '@better-effect/zf-worktrees';
import { readyStepsOf } from './room-steps.ts';
import { ALL_STEPS, scratchStepsOf } from './prepare-steps.ts';

export type ScratchRequest = Extract<InputRequest, { kind: 'scratch-worktree' }>;
export type ScratchContext = Pick<
  RequestContext,
  | 'git'
  | 'exec'
  | 'files'
  | 'privateDir'
  | 'lock'
  | 'instance'
  | 'mainClone'
  | 'worktreesFolder'
  | 'nxCacheFolder'
  | 'builtFiles'
  | 'signal'
  | 'measureMs'
  | 'prepare'
  | 'roomPrepareStages'
  | 'frozenPaths'
  | 'planBase'
  | 'publicEntries'
  | 'planVocabulary'
  | 'samePlanFiles'
  | 'openPlans'
  | 'orderSpeed'
  | 'takeRoom'
  | 'making'
  | 'kit'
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
    const sha = shaOfBase(base);
    if (sha !== undefined) {
      const found = await ctx.use(attemptGit(context.git.revParse(sha, context.mainClone)));
      return found.ok && found.value !== undefined ? undefined : `no commit ${sha}`;
    }
    const remote = await ctx.use(attemptGit(context.git.remoteHead(branch)));
    return remote.ok && remote.value !== undefined ? undefined : `no remote branch ${branch}`;
  });
}

type MergedBase =
  | { readonly kind: 'none' }
  | { readonly kind: 'made'; readonly sha: string; readonly conflicts: readonly string[] }
  | { readonly kind: 'failed'; readonly why: string };

function mergedBaseOf(
  context: ScratchContext,
  target: ScratchTarget,
  base: ScratchBase,
): Op<MergedBase> {
  return op('scratch-merged-commit')(async (ctx) => {
    if (base !== 'issue-branch-merged-with-main') return { kind: 'none' };
    const merged = await ctx.use(
      attemptGit(
        context.git.mergedCommit(
          `origin/${target.branch}`,
          'origin/main',
          `scratch merge of #${String(target.issue)}`,
        ),
      ),
    );
    return merged.ok
      ? { kind: 'made', sha: merged.value.sha, conflicts: merged.value.conflicts }
      : { kind: 'failed', why: `the merge with main failed: ${merged.detail}` };
  });
}

export interface ListedScratch {
  readonly path: string;
  readonly base: string;
  readonly conflicts: readonly string[];
  readonly prepared: boolean;
  readonly sha?: string;
  readonly unusable?: boolean;
  readonly steps?: readonly string[];
}

function stepsOfLine(value: unknown): Pick<ListedScratch, 'steps'> {
  return isArray(value) ? { steps: value.filter(isString) } : {};
}

function listedOf(line: string): ListedScratch | undefined {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { path, base, conflicts, prepared } = parsed.value;
  if (!isString(path) || !isString(base) || !isArray(conflicts) || typeof prepared !== 'boolean') {
    return undefined;
  }
  const sha = parsed.value['sha'];
  return {
    path,
    base,
    conflicts: conflicts.filter(isString),
    prepared,
    ...(isString(sha) && sha !== '' ? { sha } : {}),
    ...(parsed.value['unusable'] === true ? { unusable: true } : {}),
    ...stepsOfLine(parsed.value['steps']),
  };
}

export function headOfScratch(
  context: Pick<ScratchContext, 'git'>,
  path: string,
): Op<{ readonly sha?: string }> {
  return op('scratch-head')(async (ctx) => {
    const head = await ctx.use(attemptGit(context.git.head(path)));
    return head.ok && head.value !== '' ? { sha: head.value } : {};
  });
}

export type ScratchListing = Pick<ScratchContext, 'files' | 'privateDir'>;

export function scratchListDirOf(context: ScratchListing, runDir: string): string {
  return context.privateDir ?? runDir;
}

export function listedScratches(
  files: RunFiles,
  dir: string,
): Op<readonly ListedScratch[], StateError> {
  return op<{ errors: StateError }>('listed-scratches')(async (ctx) => {
    const read = await ctx.use(files.readSafe(`${dir}/${RUN_FILES.scratchList}`, RUNNER_FILE_MAX));
    return (read.kind === 'text' ? read.text : '')
      .split('\n')
      .filter((line) => line !== '')
      .flatMap((line) => listedOf(line) ?? []);
  });
}

interface ScratchWish {
  readonly base: ScratchBase;
  readonly current: boolean;
}

const MAIN_BASE = 'origin/main';

function stillUsable(context: ScratchContext, listed: ListedScratch): Op<boolean> {
  return op('scratch-still-usable')(async (ctx) => {
    const status = await ctx.use(attemptGit(context.git.status(listed.path)));
    return status.ok && status.value.length === 0;
  });
}

function behindMain(context: ScratchContext, listed: ListedScratch): Op<boolean> {
  return op('scratch-behind-main')(async (ctx) => {
    if (listed.base !== MAIN_BASE || listed.sha === undefined) return false;
    const main = await ctx.use(attemptGit(context.git.revParse(MAIN_BASE, context.mainClone)));
    return main.ok && main.value !== undefined && main.value !== listed.sha;
  });
}

function reusable(
  context: ScratchContext,
  runDir: string,
  { base, current }: ScratchWish,
): Op<ListedScratch | undefined, StateError> {
  return op<{ errors: StateError }>('scratch-reusable')(async (ctx) => {
    const listed = await ctx.use(listedScratches(context.files, scratchListDirOf(context, runDir)));
    const same = listed.findLast((entry) => entry.base === base);
    if (same === undefined || same.unusable === true) return undefined;
    if (current && (await ctx.use(behindMain(context, same)))) return undefined;
    return (await ctx.use(stillUsable(context, same))) ? same : undefined;
  });
}

export function listScratch(
  context: ScratchListing,
  runDir: string,
  info: ListedScratch,
): Op<void, StateError> {
  const dir = scratchListDirOf(context, runDir);
  return context.files.appendText(`${dir}/${RUN_FILES.scratchList}`, `${JSON.stringify(info)}\n`);
}

function noRecord(): Op<void, StateError> {
  return op<{ errors: StateError }>('scratch-no-record')(async () => Promise.resolve());
}

interface ScratchPlaced {
  readonly merged: MergedBase;
  readonly made: WorktreeMade | undefined;
}

function scratchPlaced(
  context: ScratchContext,
  target: ScratchTarget,
  base: ScratchBase,
): Op<ScratchPlaced, StateError> {
  const { branch } = target;
  const root = scratchRootOf(context.mainClone, context.worktreesFolder, target.runId);
  return op<{ errors: StateError }>('scratch-placed')(async (ctx) => {
    const taken = await ctx.use(
      recover(takenNamesOf(context.git, context.files, root), {
        GitError: (): ReadonlySet<string> => new Set<string>(),
        StateError: (): ReadonlySet<string> => new Set<string>(),
      }),
    );
    const merged = await ctx.use(mergedBaseOf(context, target, base));
    if (merged.kind === 'failed') return { merged, made: undefined };
    const made = await ctx.use(
      makeWorktree(context.git, context.lock, {
        plan: scratchPlan({
          state: target.state,
          issue: target.issue,
          branch,
          base,
          taken,
          root,
          ...(merged.kind === 'made' ? { commitish: merged.sha } : {}),
        }),
        runId: target.runId,
        instance: context.instance,
        scratch: true,
        takeRoom: context.takeRoom,
        record: noRecord,
      }),
    );
    return { merged, made };
  });
}

export function scratchOf(
  context: ScratchContext,
  target: ScratchTarget,
  base: ScratchBase,
  current = false,
  steps?: readonly string[],
): Op<Scratched, StateError> {
  const { branch } = target;
  return op<{ errors: StateError }>('scratch-worktree')(async (ctx) => {
    const problem = await ctx.use(preflight(context, base, branch));
    if (problem !== undefined) return scratchFailure(problem);
    const same = await ctx.use(reusable(context, target.runDir, { base, current }));
    if (same !== undefined) return { info: same, failed: [], stopped: false };
    const placed = scratchPlaced(context, target, base);
    const { merged, made } = await ctx.use(
      context.making === undefined ? placed : context.making.run(placed),
    );
    if (merged.kind === 'failed') return scratchFailure(merged.why);
    if (made?.kind !== 'made')
      return scratchFailure(made?.kind === 'failed' ? made.detail : 'no scratch worktree');
    const conflicts = merged.kind === 'made' ? merged.conflicts : [];
    return ctx.use(
      preparedScratch(context, target, {
        path: made.record.path,
        base,
        conflicts,
        room: made.room,
        head: made.baseSha,
        steps,
      }),
    );
  });
}

interface ScratchMade extends Pick<ListedScratch, 'path' | 'base' | 'conflicts'> {
  readonly room: PoolNote | undefined;
  readonly head: string;
  readonly steps: readonly string[] | undefined;
}

function preparedScratch(
  context: ScratchContext,
  target: ScratchTarget,
  scratch: ScratchMade,
): Op<Scratched, StateError> {
  const { room, head: at, steps, ...made } = scratch;
  return op<{ errors: StateError }>('scratch-prepared')(async (ctx) => {
    const ready =
      made.conflicts.length > 0 ? [] : await ctx.use(readyStepsOf(context, { room, head: at }));
    const prepared =
      made.conflicts.length > 0
        ? undefined
        : await ctx.use(
            prepareWorktree(context.exec, context.files, {
              git: context.git,
              worktree: made.path,
              mainClone: context.mainClone,
              nxCacheFolder: context.nxCacheFolder,
              runDir: target.runDir,
              signal: context.signal,
              times: context.prepare,
              skip: ready,
              steps: steps ?? scratchStepsOf(context.orderSpeed, target.state),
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
    const head = await ctx.use(headOfScratch(context, made.path));
    const done =
      steps === undefined || prepared === undefined
        ? {}
        : { steps: ALL_STEPS.filter((key) => steps.includes(key) || ready.includes(key)) };
    const info: ListedScratch = { ...made, prepared: prepared !== undefined, ...head, ...done };
    await ctx.use(listScratch(context, target.runDir, info));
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
