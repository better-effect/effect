import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { STOP_CAUSE } from '@better-effect/zf-model';
import type { SlotRecord, StopKind } from '@better-effect/zf-model';
import { RELEASE_BUDGET_MS, RELEASE_REPEAT_MS } from './stop-policy.ts';
import type { StopPorts } from './stop-ports.ts';
import type { LiveClaim } from './steps.ts';

export function isReleased(ports: StopPorts, slot: string): boolean {
  const current = ports.state.get().slots.find((each) => each.slot === slot);
  return current?.run === null || current?.run === undefined || current.run.finish.released;
}

export function finishStopped(
  ports: StopPorts,
  slot: string,
  stopping: Exclude<StopKind, 'none'>,
): Op<boolean> {
  return op('stop-finish-stopped')(async (ctx) => {
    const done = await ctx.use(
      settle(
        ports.finish({
          slot,
          cause: { kind: 'failed', cause: STOP_CAUSE, outcome: 'stopped' },
          from: 'release',
          keepWorktree: true,
          stopping,
        }),
      ),
    );
    if (done.kind !== 'ok') {
      ports.log.event({ slot, event: 'stop-finish-failed', detail: { result: done.kind } });
    }
    return isReleased(ports, slot);
  });
}

function liveClaimOf(slot: SlotRecord): LiveClaim | undefined {
  const run = slot.run;
  return run === null
    ? undefined
    : { issue: run.issue, ref: run.claimRef, leaseUntil: run.leaseUntil };
}

export function releaseWithin(
  ports: StopPorts,
  slot: SlotRecord,
  stopping: Exclude<StopKind, 'none'>,
): Op<LiveClaim | undefined> {
  return op('stop-release-within')(async (ctx) => {
    const started = ports.clock.now();
    for (;;) {
      if (await ctx.use(finishStopped(ports, slot.slot, stopping))) return undefined;
      if (ports.clock.now() - started >= RELEASE_BUDGET_MS) break;
      await ports.clock.sleep(RELEASE_REPEAT_MS, { signal: ctx.signal });
    }
    const current = ports.state.get().slots.find((each) => each.slot === slot.slot);
    const claim = liveClaimOf(current ?? slot);
    ports.log.event({
      slot: slot.slot,
      event: 'claim-left-live',
      detail: { issue: claim?.issue ?? 0 },
    });
    return claim;
  });
}
