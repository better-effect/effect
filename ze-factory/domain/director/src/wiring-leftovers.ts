import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { homeOf, instanceIDOf, runFolderOf, valueOp } from '@better-effect/zf-model';
import type { DirectorState, SerialLock } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import {
  noteTidy,
  pruneEarlier,
  pruneLeftovers,
  pruneRooms,
  pruneScratches,
  remoteIssueBranches,
  runStandingOf,
  scratchRootOf,
  worktreesRootOf,
} from '@better-effect/zf-worktrees';
import type {
  AsidePrune,
  EarlierEnd,
  EarlierRule,
  LeftoverScope,
  MergedRule,
  PatchSink,
  ScratchPruneEnd,
  StandingOf,
  TidyBound,
  TidyNoter,
  WorkedFolders,
} from '@better-effect/zf-worktrees';
import { earlierRuleOf, runRootsOf } from './earlier-names.ts';
import { tailKey } from './finish-tail.ts';
import type { WiringContext } from './loop-context.ts';
import { sinkFactoryOf } from './wiring-scratch-patch.ts';
import type { PruneCounts } from './housekeeping.ts';

export interface StartPruneInput {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly log: Log;
  readonly state: DirectorState;
  readonly instance: string;
  readonly earlier?: EarlierRule;
  readonly standing: StandingOf;
  readonly root: string;
  readonly legacyRoot: string;
  readonly sinkOf: (runID: string) => PatchSink;
  readonly extraKeep?: ReadonlySet<string>;
  readonly note?: TidyNoter;
  readonly lockLight?: boolean;
  readonly aside?: AsidePrune;
  readonly merged?: MergedRule;
  readonly worked?: WorkedFolders;
  readonly keepChanges?: ReadonlySet<string>;
  readonly bound?: TidyBound | undefined;
}

export function liveWorktreePaths(state: DirectorState): ReadonlySet<string> {
  return new Set(
    state.slots.flatMap((slot) => (slot.run?.worktree ? [slot.run.worktree.path] : [])),
  );
}

export function liveBranchesOf(state: DirectorState): readonly string[] {
  return state.slots.flatMap(({ run }) =>
    run === null
      ? []
      : [`issue-${String(run.issue)}`, run.targetBranch ?? [], run.worktree?.branch ?? []].flat(),
  );
}

function earlierEndOf(
  input: StartPruneInput,
  scope: LeftoverScope,
  keep: ReadonlySet<string>,
): Op<EarlierEnd> {
  const { earlier: rule, root, legacyRoot, bound } = input;
  return rule === undefined
    ? valueOp<EarlierEnd>({ judged: [], pruned: [] })
    : pruneEarlier(input.git, scope, { rule, root, legacyRoot, keep, bound });
}

export function pruneAtStart(input: StartPruneInput): Op<PruneCounts> {
  return op('prune-leftovers-at-start')(async (ctx) => {
    const { state } = input;
    const held = new Set([...liveWorktreePaths(state), ...(input.extraKeep ?? [])]);
    const remoteBranches = await ctx.use(remoteIssueBranches(input.git));
    const scope = {
      owner: `${state.login}/${state.machine}/`,
      instance: input.instance,
      standing: input.standing,
      lock: input.lock,
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.merged === undefined ? {} : { merged: input.merged }),
      ...(input.lockLight === true ? { lockLight: true } : {}),
      ...(remoteBranches === undefined ? {} : { remoteBranches }),
    };
    const { judged, pruned: earlier } = await ctx.use(earlierEndOf(input, scope, held));
    const keep = new Set([...held, ...judged]);
    const issues = await ctx.use(
      pruneLeftovers(input.git, scope, {
        root: input.root,
        keep,
        worked: input.worked,
        bound: input.bound,
        ...(input.aside === undefined ? {} : { aside: input.aside }),
      }),
    );
    const rooms = await ctx.use(
      pruneRooms(input.git, scope, { root: input.root, keep, bound: input.bound }),
    );
    const scratches = await ctx.use(
      pruneScratches(input.git, scope, {
        root: input.root,
        keep,
        legacyRoot: input.legacyRoot,
        sinkOf: input.sinkOf,
        worked: input.worked,
        keepChanges: input.keepChanges,
        bound: input.bound,
      }),
    );
    for (const each of [...earlier, ...issues, ...rooms]) {
      input.log.event({
        event: 'leftover-worktree-removed',
        detail: { path: each.path, name: each.name, why: each.why },
      });
    }
    for (const each of scratches) logScratchEnd(input.log, each);
    const removed = [
      ...earlier,
      ...issues,
      ...rooms,
      ...scratches.filter((each) => each.kind === 'removed'),
    ];
    for (const each of removed) noteRemoved(scope, each);
    return {
      worktrees: earlier.length + issues.length + rooms.length,
      scratch: scratches.filter((each) => each.kind === 'removed').length,
    };
  });
}

function noteRemoved(
  scope: { readonly note?: TidyNoter },
  each: { readonly path: string; readonly why: string; readonly merged?: boolean },
): void {
  noteTidy(scope, {
    path: each.path,
    outcome: 'removed',
    why: each.why,
    ...(each.merged === true ? { merged: true } : {}),
  });
}

function logScratchEnd(log: Log, end: ScratchPruneEnd): void {
  if (end.kind === 'kept') {
    log.event({ event: 'scratch-kept', detail: { path: end.path, reason: end.reason } });
    return;
  }
  log.event({
    event: 'leftover-worktree-removed',
    detail: { path: end.path, name: end.name, why: end.why },
  });
  if (end.patch !== undefined) {
    log.event({
      event: 'scratch-patch-saved',
      detail: { path: end.path, patch: end.patch, base: end.base ?? '' },
    });
  }
}

export function instanceHomeOf(home: string): string {
  return path.isAbsolute(home) ? home : path.resolve(home);
}

export function instanceOf(c: WiringContext): string {
  return instanceIDOf(instanceHomeOf(homeOf(c.deps.env, c.deps.host.userHome)));
}

export function standingOf(c: WiringContext, files: RunFiles): StandingOf {
  return runStandingOf({
    state: () => c.cell.get(),
    files,
    commonDir: c.commonDir,
    scratchFolder: c.plan.config.scratchFolder,
    earlierFolders: c.plan.config.earlierScratchFolders,
  });
}

function tailAware(c: WiringContext, standing: StandingOf): StandingOf {
  return (runID) => (c.memory.tasks.has(tailKey(runID)) ? valueOp('live') : standing(runID));
}

export function startPruneOf(c: WiringContext, files: RunFiles): StartPruneInput {
  const { mainClone, config } = c.plan;
  return {
    git: c.git,
    lock: c.lock,
    log: c.deps.log,
    state: c.cell.get(),
    instance: instanceOf(c),
    earlier: earlierRuleOf({
      files,
      roots: runRootsOf(c.commonDir, config),
      now: () => c.deps.clock.now(),
    }),
    standing: tailAware(c, standingOf(c, files)),
    root: worktreesRootOf(mainClone, config.worktreesFolder),
    legacyRoot: path.join(c.commonDir, config.scratchFolder),
    sinkOf: sinkFactoryOf(files, {
      runFolder: (runID) => runFolderOf(c.commonDir, config.scratchFolder, runID),
      scratchRoot: (runID) => scratchRootOf(mainClone, config.worktreesFolder, runID),
    }),
  };
}
