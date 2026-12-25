import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { homeOf, instanceIDOf, runFolderOf } from '@better-effect/zf-model';
import type { DirectorState, SerialLock } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import {
  noteTidy,
  pruneLeftovers,
  pruneRooms,
  pruneScratches,
  remoteIssueBranches,
  retireRooms,
  runStandingOf,
  scratchRootOf,
} from '@better-effect/zf-worktrees';
import type {
  AsidePrune,
  MergedRule,
  PatchSink,
  ScratchPruneEnd,
  StandingOf,
  TidyNoter,
  WorkedFolders,
} from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import { sinkFactoryOf } from './wiring-scratch-patch.ts';
import type { PruneCounts } from './housekeeping.ts';
import type { EndReport } from './steps.ts';

export interface StartPruneInput {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly log: Log;
  readonly state: DirectorState;
  readonly instance: string;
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
}

export function liveWorktreePaths(state: DirectorState): ReadonlySet<string> {
  return new Set(
    state.slots.flatMap((slot) => (slot.run?.worktree ? [slot.run.worktree.path] : [])),
  );
}

export function pruneAtStart(input: StartPruneInput): Op<PruneCounts> {
  return op('prune-leftovers-at-start')(async (ctx) => {
    const { state } = input;
    const keep = new Set([...liveWorktreePaths(state), ...(input.extraKeep ?? [])]);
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
    const issues = await ctx.use(
      pruneLeftovers(input.git, scope, {
        root: input.root,
        keep,
        worked: input.worked,
        ...(input.aside === undefined ? {} : { aside: input.aside }),
      }),
    );
    const rooms = await ctx.use(pruneRooms(input.git, scope, { root: input.root, keep }));
    const scratches = await ctx.use(
      pruneScratches(input.git, scope, {
        root: input.root,
        keep,
        legacyRoot: input.legacyRoot,
        sinkOf: input.sinkOf,
        worked: input.worked,
        keepChanges: input.keepChanges,
      }),
    );
    for (const each of [...issues, ...rooms]) {
      input.log.event({
        event: 'leftover-worktree-removed',
        detail: { path: each.path, name: each.name, why: each.why },
      });
    }
    for (const each of scratches) logScratchEnd(input.log, each);
    const removed = [...issues, ...rooms, ...scratches.filter((each) => each.kind === 'removed')];
    for (const each of removed) noteRemoved(scope, each);
    return {
      worktrees: issues.length + rooms.length,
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

export function endAllRetiringRooms(c: WiringContext, ended: Op<EndReport>): Op<EndReport> {
  return op('wiring-end-all')(async (ctx) => {
    const report = await ctx.use(ended);
    const retired = await ctx.use(
      settle(
        retireRooms(c.git, c.lock, {
          root: `${c.plan.mainClone}/${c.plan.config.worktreesFolder}`,
          instance: instanceOf(c),
        }),
      ),
    );
    for (const end of retired.kind === 'ok' ? retired.value : []) {
      c.deps.log.event(
        end.kind === 'removed'
          ? { event: 'room-retired', detail: { path: end.path } }
          : { event: 'room-kept', detail: { path: end.path, reason: end.reason } },
      );
    }
    return report;
  });
}

export function startPruneOf(c: WiringContext, files: RunFiles): StartPruneInput {
  const { mainClone, config } = c.plan;
  return {
    git: c.git,
    lock: c.lock,
    log: c.deps.log,
    state: c.cell.get(),
    instance: instanceOf(c),
    standing: standingOf(c, files),
    root: `${mainClone}/${config.worktreesFolder}`,
    legacyRoot: path.join(c.commonDir, config.scratchFolder),
    sinkOf: sinkFactoryOf(files, {
      runFolder: (runID) => runFolderOf(c.commonDir, config.scratchFolder, runID),
      scratchRoot: (runID) => scratchRootOf(mainClone, config.worktreesFolder, runID),
    }),
  };
}
