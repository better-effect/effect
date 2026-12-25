import { all, timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunRecord, SlotRecord } from '@better-effect/zf-model';
import { holdOnce } from './beat.ts';
import { afterContinue, beatInputFor, finishBeats } from './recover.ts';
import type { RecoverPorts } from './recover.ts';

export const HOLD_WIDTH = 6;
export const HOLD_DEADLINE_MS = 20_000;

interface HeldRun {
  readonly slot: SlotRecord;
  readonly run: RunRecord;
}

function claimsOf(slots: readonly SlotRecord[]): readonly HeldRun[] {
  return slots
    .flatMap((slot) =>
      slot.role === 'worker' && slot.run !== null ? [{ slot, run: slot.run }] : [],
    )
    .filter(
      ({ slot, run }) =>
        run.claimCommentId !== null &&
        !run.finish.released &&
        (slot.phase !== 'finishing' || finishBeats(run)),
    )
    .toSorted((a, b) => Date.parse(a.run.leaseUntil) - Date.parse(b.run.leaseUntil));
}

export interface HoldInput {
  readonly keepMs?: number;
}

function leaseStands(run: RunRecord, now: number, keepMs: number | undefined): boolean {
  return keepMs !== undefined && Date.parse(run.leaseUntil) - now >= keepMs;
}

export function holdAll(ports: RecoverPorts, input: HoldInput = {}): Op<ReadonlySet<string>> {
  return op('hold-all')(async (ctx) => {
    const claims = claimsOf(ports.state.get().slots);
    const held = new Set<string>();
    if (claims.length === 0) return held;
    const startedAt = ports.clock.now();
    const kept = claims.filter(({ run }) => leaseStands(run, startedAt, input.keepMs));
    for (const { slot } of kept) {
      held.add(slot.slot);
      afterContinue(ports, slot);
    }
    let open = true;
    const due = claims.filter((claim) => !kept.includes(claim));
    const beats = due.map(({ slot, run }) =>
      op('hold-one')(async (one) => {
        const beat = await one.use(settle(holdOnce(beatInputFor(ports, slot, run))));
        if (!open || beat.kind !== 'ok' || beat.value.kind !== 'beaten') return;
        held.add(slot.slot);
        afterContinue(ports, slot);
      }),
    );
    const done = await ctx.use(
      settle(timeout(all(beats, { concurrency: HOLD_WIDTH }), HOLD_DEADLINE_MS)),
    );
    open = false;
    ports.log.event({
      event: 'claims-held',
      detail: {
        claims: claims.length,
        held: held.size,
        ...(input.keepMs === undefined ? {} : { kept: kept.length }),
        cut: done.kind !== 'ok',
        ms: ports.clock.now() - startedAt,
      },
    });
    return held;
  });
}
