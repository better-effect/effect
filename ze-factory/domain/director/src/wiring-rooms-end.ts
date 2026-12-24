import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { retireRooms, RETIRE_PARALLEL } from '@better-effect/zf-worktrees';
import type { RoomEnd } from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import type { EndReport } from './steps.ts';
import { RETIRE_BUDGET_MS } from './stop-policy.ts';
import { instanceOf } from './wiring-leftovers.ts';

function logEnd(c: WiringContext, end: RoomEnd): void {
  if (end.kind === 'left') return;
  c.deps.log.event(
    end.kind === 'removed'
      ? { event: 'room-retired', detail: { path: end.path } }
      : { event: 'room-kept', detail: { path: end.path, reason: end.reason } },
  );
}

function tellFound(c: WiringContext, rooms: number, limitMs: number): void {
  c.deps.log.event({
    event: 'rooms-retire-started',
    detail: { rooms, limitMs, parallel: RETIRE_PARALLEL },
  });
  if (rooms === 0) return;
  c.deps.log.line(
    'contribute',
    `removing ${String(rooms)} rooms of the slots, at most about ${String(limitMs / 1000)} s`,
  );
}

function countOf(ends: readonly RoomEnd[], kind: RoomEnd['kind']): number {
  return ends.filter((end) => end.kind === kind).length;
}

function endedRunsOf(c: WiringContext): ReadonlySet<string> {
  const live = new Set(c.cell.get().slots.map((record) => record.run?.runId));
  return new Set([...c.memory.heldRuns].filter((runID) => !live.has(runID)));
}

export function endAllRetiringRooms(c: WiringContext, ended: Op<EndReport>): Op<EndReport> {
  return op('wiring-end-all')(async (ctx) => {
    const report = await ctx.use(ended);
    const { clock, log } = c.deps;
    const from = clock.now();
    const ends: RoomEnd[] = [];
    const retired = await ctx.use(
      settle(
        retireRooms(c.git, c.lock, {
          mainClone: c.plan.mainClone,
          worktreesFolder: c.plan.config.worktreesFolder,
          slots: c.cell.get().slots.map((record) => record.slot),
          instance: instanceOf(c),
          runs: endedRunsOf(c),
          inTime: () => clock.now() - from < RETIRE_BUDGET_MS,
          onFound: (rooms) => {
            tellFound(c, rooms, RETIRE_BUDGET_MS);
          },
          onEnd: (end) => {
            ends.push(end);
            logEnd(c, end);
          },
        }),
      ),
    );
    log.event({
      event: 'rooms-retire-ended',
      detail: {
        ok: retired.kind === 'ok',
        ...(retired.kind === 'ok'
          ? {}
          : { reason: retired.kind === 'failure' ? retired.error.message : retired.kind }),
        removed: countOf(ends, 'removed'),
        kept: countOf(ends, 'kept'),
        left: countOf(ends, 'left'),
        ms: clock.now() - from,
      },
    });
    return report;
  });
}
