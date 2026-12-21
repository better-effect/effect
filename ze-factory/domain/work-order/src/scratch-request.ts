import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES } from '@better-effect/zf-model/internal/constants.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { prepareWorktree } from '@better-effect/zf-worktrees/internal/prepare.ts';
import { input, SCRATCH_NOTE, askedOf } from './request-kinds.ts';
import type { Gathered, InputRequest, RequestContext, Scratched } from './request-kinds.ts';
import type { WorkOrder } from '@better-effect/zf-model/internal/documents.ts';
import type { WorkState } from '@better-effect/zf-model/internal/model.ts';
import type { RunFiles } from '@better-effect/zf-state/internal/run-files.ts';
import { attemptGit } from '@better-effect/zf-model/internal/serial-lock.ts';
import { makeWorktree, takenNamesOf } from '@better-effect/zf-worktrees/internal/worktree.ts';
import { scratchPlan, scratchRootOf } from '@better-effect/zf-worktrees/internal/worktree-plan.ts';
import type { ScratchBase } from '@better-effect/zf-worktrees/internal/worktree-plan.ts';

const CONFLICT_CODES: readonly string[] = Object.freeze(['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD']);

export type ScratchRequest = Extract<InputRequest, { kind: 'scratch-worktree' }>;
export type ScratchContext = Pick<
  RequestContext,
  'git' | 'exec' | 'files' | 'lock' | 'mainClone' | 'worktreesFolder' | 'nxCacheFolder' | 'signal'
>;
export interface ScratchTarget {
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

function scratchFailure(reason: string): Scratched {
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

function conflictsAfterMerge(
  context: ScratchContext,
  path: string,
  base: ScratchBase,
): Op<readonly string[]> {
  return op('scratch-merge')(async (ctx) => {
    if (base !== 'issue-branch-merged-with-main') return [];
    const merged = await ctx.use(
      attemptGit(context.git.merge(path, 'origin/main', 'no-commit-no-ff')),
    );
    if (!merged.ok || merged.value !== 'conflict') return [];
    const status = await ctx.use(attemptGit(context.git.status(path)));
    return status.ok ? conflictsOf(status.value) : [];
  });
}

interface ListedScratch {
  readonly path: string;
  readonly base: string;
  readonly conflicts: readonly string[];
  readonly prepared: boolean;
}

function listedOf(line: string): ListedScratch | undefined {
  const parsed = parseJson(line);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { path, base, conflicts, prepared } = parsed.value;
  if (!isString(path) || !isString(base) || !isArray(conflicts) || typeof prepared !== 'boolean') {
    return undefined;
  }
  return { path, base, conflicts: conflicts.filter(isString), prepared };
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
        scratch: true,
        record: noRecord,
      }),
    );
    if (made.kind !== 'made')
      return scratchFailure(made.kind === 'failed' ? made.detail : 'no scratch worktree');
    const { path } = made.record;
    const conflicts = await ctx.use(conflictsAfterMerge(context, path, base));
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
    const info: ListedScratch = { path, base, conflicts, prepared: prepared !== undefined };
    await ctx.use(
      context.files.appendText(
        `${target.runDir}/${RUN_FILES.scratchList}`,
        `${JSON.stringify(info)}\n`,
      ),
    );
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
