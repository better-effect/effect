import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { homeOf, instanceIDOf } from '@better-effect/zf-model';
import type { DirectorState, SerialLock } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import {
  pruneLeftovers,
  pruneRooms,
  retireRooms,
  runStandingOf,
} from '@better-effect/zf-worktrees';
import type { StandingOf } from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import type { EndReport } from './steps.ts';

export interface StartPruneInput {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly log: Log;
  readonly state: DirectorState;
  readonly instance: string;
  readonly standing: StandingOf;
  readonly root: string;
}

export function pruneAtStart(input: StartPruneInput): Op<void> {
  return op('prune-leftovers-at-start')(async (ctx) => {
    const { state } = input;
    const keep = new Set(
      state.slots.flatMap((slot) => (slot.run?.worktree ? [slot.run.worktree.path] : [])),
    );
    const scope = {
      owner: `${state.login}/${state.machine}/`,
      instance: input.instance,
      standing: input.standing,
      lock: input.lock,
    };
    const issues = await ctx.use(pruneLeftovers(input.git, scope, { root: input.root, keep }));
    const rooms = await ctx.use(pruneRooms(input.git, scope, { root: input.root, keep }));
    const pruned = [...issues, ...rooms];
    for (const each of pruned) {
      input.log.event({
        event: 'leftover-worktree-removed',
        detail: { path: each.path, name: each.name, why: each.why },
      });
    }
  });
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
