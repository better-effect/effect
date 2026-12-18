import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from './errors.ts';
import { prepareWorktree } from './prepare.ts';
import { input, SCRATCH_NOTE, askedOf } from './request-kinds.ts';
import type {
  Gathered,
  InputRequest,
  RequestContext,
  RequestRun,
  Scratched,
} from './request-kinds.ts';
import { attempt } from './serial-lock.ts';
import { makeWorktree, scratchPlan, takenNamesOf } from './worktree.ts';
import type { ScratchBase } from './worktree.ts';

const CONFLICT_CODES: readonly string[] = Object.freeze(['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD']);

export type ScratchRequest = Extract<InputRequest, { kind: 'scratch-worktree' }>;

function conflictsOf(lines: readonly string[]): readonly string[] {
  return lines
    .filter((line) => CONFLICT_CODES.includes(line.slice(0, 2)))
    .map((line) => line.slice(3));
}

function scratchFailure(reason: string): Scratched {
  return { info: undefined, failed: [reason], stopped: false, worktree: undefined };
}

function preflight(
  context: RequestContext,
  run: RequestRun,
  base: ScratchBase,
  branch: string,
): Op<string | undefined> {
  return op('scratch-preflight')(async (ctx) => {
    const { worktree } = run.order;
    if (worktree !== null) return `this run has a worktree: ${worktree.path}`;
    if (base === 'origin/main') return undefined;
    const remote = await ctx.use(attempt(context.git.remoteHead(branch)));
    return remote.ok && remote.value !== undefined ? undefined : `no remote branch ${branch}`;
  });
}

function conflictsAfterMerge(
  context: RequestContext,
  path: string,
  base: ScratchBase,
): Op<readonly string[]> {
  return op('scratch-merge')(async (ctx) => {
    if (base !== 'issue-branch-merged-with-main') return [];
    const merged = await ctx.use(
      attempt(context.git.merge(path, 'origin/main', 'no-commit-no-ff')),
    );
    if (!merged.ok || merged.value !== 'conflict') return [];
    const status = await ctx.use(attempt(context.git.status(path)));
    return status.ok ? conflictsOf(status.value) : [];
  });
}

export function scratchOf(
  context: RequestContext,
  run: RequestRun,
  base: ScratchBase,
): Op<Scratched, StateError> {
  const { order } = run;
  const branch = order.pull?.branch ?? `issue-${String(order.issue.number)}`;
  const root = `${context.mainClone}/${context.worktreesFolder}`;
  return op<{ errors: StateError }>('scratch-worktree')(async (ctx) => {
    const problem = await ctx.use(preflight(context, run, base, branch));
    if (problem !== undefined) return scratchFailure(problem);
    if (run.scratch !== undefined) {
      return {
        info: { path: run.scratch.path, base, conflicts: [] },
        failed: [],
        stopped: false,
        worktree: run.scratch,
      };
    }
    const taken = await ctx.use(
      recover(takenNamesOf(context.git, context.files, root), {
        GitError: (): ReadonlySet<string> => new Set<string>(),
        StateError: (): ReadonlySet<string> => new Set<string>(),
      }),
    );
    const made = await ctx.use(
      makeWorktree(context.git, context.lock, {
        plan: scratchPlan({
          state: order.state,
          issue: order.issue.number,
          branch,
          base,
          taken,
          root,
        }),
        runId: order.runId,
        scratch: true,
        record: (worktree) => context.record({ worktree }),
      }),
    );
    if (made.kind !== 'made')
      return scratchFailure(made.kind === 'failed' ? made.detail : 'no scratch worktree');
    const { path } = made.record;
    const conflicts = await ctx.use(conflictsAfterMerge(context, path, base));
    const prepared = await ctx.use(
      prepareWorktree(context.exec, context.files, {
        worktree: path,
        mainClone: context.mainClone,
        nxCacheFolder: context.nxCacheFolder,
        runDir: order.runDir,
        signal: context.signal,
      }),
    );
    if (prepared.kind === 'stopped')
      return { info: undefined, failed: [], stopped: true, worktree: made.record };
    if (prepared.kind === 'failed') {
      return {
        info: undefined,
        failed: [`${prepared.cause}; see ${prepared.log}`],
        stopped: false,
        worktree: made.record,
      };
    }
    return {
      info: { path, base, conflicts },
      failed: [],
      stopped: false,
      worktree: made.record,
    };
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
