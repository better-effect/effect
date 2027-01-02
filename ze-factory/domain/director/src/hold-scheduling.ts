import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  HALF_OPEN_CAUSES,
  HOUR_MS,
  MINUTE_MS,
  NO_LIMIT,
  boundedEvidence,
  holdLifted,
  holdPolicyOf,
  isoOf,
  messageOf,
  probeFailed,
  probeStarted,
  sameHold,
  sessionErrored,
  slotParked,
  vendorScopeOf,
} from '@better-effect/zf-model';
import type {
  BreakerConfig,
  DirectorState,
  HoldCause,
  HoldPolicy,
  HoldRecord,
  SlotRecord,
  StateError,
} from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import { ownProbe } from './hold-inspections.ts';
import { heldMinutes, holdEvent } from './hold-report.ts';
import { failedRunsCleared, holdStands, keyOf, resumption } from './hold-state.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import type { ProbeResult } from './steps.ts';
import { providerWaiting } from './vendor-faults.ts';

const LATER_MS = 15 * MINUTE_MS;
const PROBE_RESET: readonly HoldCause[] = Object.freeze(['model-failures', 'job-passes']);

export function policyOf(breakers: BreakerConfig): (record: HoldRecord) => HoldPolicy {
  return (record) => holdPolicyOf(breakers, record.scope, record.cause);
}

function later(
  record: HoldRecord,
  notBefore: number,
): (holds: readonly HoldRecord[]) => readonly HoldRecord[] {
  return (holds) =>
    holds.map((each) =>
      sameHold(each, record) ? { ...each, nextProbeAt: isoOf(notBefore) } : each,
    );
}

function changeHeld(
  context: LoopContext,
  record: HoldRecord,
  change: (holds: readonly HoldRecord[]) => readonly HoldRecord[],
): Op<boolean, StateError> {
  return op<{ errors: StateError }>('holds-change-held')(async (task) => {
    const live = { stands: false };
    await task.use(
      updateHolds(context.cell, (holds) => {
        live.stands = holdStands(holds, record);
        return live.stands ? change(holds) : holds;
      }),
    );
    return live.stands;
  });
}

function applyResult(
  context: LoopContext,
  record: HoldRecord,
  result: ProbeResult,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-apply-result')(async (task) => {
    const { log } = context.deps;
    const policy = holdPolicyOf(context.plan.config.breakers, record.scope, record.cause);
    if (result.kind === 'passed') {
      const slot = record.scope.startsWith('slot:');
      const lift = changeHeld(context, record, (holds) => holdLifted(holds, keyOf(record)));
      if (!slot && !(await task.use(lift))) return;
      const kind = slot ? 'slot-unparked' : 'hold-lifted';
      holdEvent(log, kind, record, { minutes: heldMinutes(record, now) });
      return;
    }
    if (result.kind === 'later') {
      const ceiling = now + policy.maxMs;
      const notBefore = Math.min(result.notBefore, ceiling);
      await task.use(changeHeld(context, record, later(record, notBefore)));
      return;
    }
    const evidence = boundedEvidence(result.evidence);
    const held = await task.use(
      changeHeld(context, record, (holds) =>
        probeFailed(holds, { ...keyOf(record), evidence, now, policy }),
      ),
    );
    if (!held) return;
    const next = holdsOf(context.cell.get()).find((each) => sameHold(each, record));
    holdEvent(log, 'hold-probe', next ?? record, { kind: 'failed' });
  });
}

function halfOpen(
  held: SlotRecord,
  cause: HoldRecord['cause'],
  limit: number,
): Pick<SlotRecord, 'failedInRow' | 'repeatedCause'> {
  if (!PROBE_RESET.includes(cause)) return { failedInRow: held.failedInRow };
  if (limit !== NO_LIMIT) return { failedInRow: limit - 1 };
  return { failedInRow: held.failedInRow, repeatedCause: null };
}

function openedSlot(held: SlotRecord, cause: HoldCause, limit: number): SlotRecord {
  return {
    ...held,
    ...halfOpen(held, cause, limit),
    session:
      held.session.state === 'needs-person' ? { ...held.session, state: 'cleared' } : held.session,
  };
}

function openHeld(context: LoopContext, record: HoldRecord): Op<boolean, StateError> {
  return op<{ errors: StateError }>('holds-open-held')(async (task) => {
    const { limits } = context.knowledge;
    const limit = record.cause === 'job-passes' ? limits.failedPasses : limits.failedRuns.slotInRow;
    const { resume, told } = resumption(context);
    const live = { stands: false };
    await task.use(
      context.cell.update((state) => {
        live.stands = holdStands(holdsOf(state), record);
        if (!live.stands) return state;
        const holds = probeStarted(holdsOf(state), keyOf(record));
        const slots = state.slots.map((slot) => {
          if (record.scope !== `slot:${slot.slot}`) return slot;
          const opened = openedSlot(slot, record.cause, limit);
          return slotParked(holds, slot.slot) ? opened : resume(opened);
        });
        return { ...state, holds, slots };
      }),
    );
    if (live.stands) told();
    return live.stands;
  });
}

function probeOne(
  context: LoopContext,
  memory: LoopMemory,
  record: HoldRecord,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-probe-one')(async (task) => {
    if (
      record.cause === 'provider-limited' &&
      providerWaiting({ state: context.cell.get(), watch: memory.watch, scope: record.scope })
    ) {
      await task.use(
        applyResult(context, record, { kind: 'later', notBefore: now + LATER_MS }, now),
      );
      return;
    }
    if (HALF_OPEN_CAUSES.includes(record.cause)) {
      if (!(await task.use(openHeld(context, record)))) return;
      holdEvent(
        context.deps.log,
        record.scope.startsWith('slot:') ? 'slot-unparked' : 'hold-probe',
        record,
        { kind: 'half-open' },
      );
      return;
    }
    const work = ownProbe(context, memory, record, now);
    const probed = await task.use(settle(work));
    if (probed.kind === 'aborted') return;
    if (probed.kind !== 'ok') {
      await task.use(
        applyResult(
          context,
          record,
          { kind: 'failed', evidence: `probe-defect: ${messageOf(probed)}` },
          now,
        ),
      );
      return;
    }
    if (probed.value.kind === 'stale') return;
    await task.use(applyResult(context, record, probed.value, now));
  });
}

export function scopeBusy(state: DirectorState, record: HoldRecord): boolean {
  return state.slots.some((slot) => {
    if (slot.role !== 'worker' || slot.run === null) return false;
    return (
      record.scope === 'runner' ||
      (record.scope === vendorScopeOf(slot.vendor) && !sessionErrored(slot.run)) ||
      record.scope === `slot:${slot.slot}`
    );
  });
}

export function probeAll(
  context: LoopContext,
  memory: LoopMemory,
  due: readonly HoldRecord[],
  quiet: readonly HoldRecord[],
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-probe-all')(async (task) => {
    for (const record of quiet) {
      const before = holdsOf(context.cell.get());
      await task.use(updateHolds(context.cell, (holds) => holdLifted(holds, keyOf(record))));
      await task.use(failedRunsCleared(context.cell, before));
      holdEvent(context.deps.log, 'hold-lifted', record, {
        minutes: heldMinutes(record, now),
        quiet: true,
      });
    }
    for (const record of due) await task.use(probeOne(context, memory, record, now));
  });
}

export function escalateMsOf(context: LoopContext): number {
  return context.plan.config.breakers.holdEscalateHours * HOUR_MS;
}

function escalateOne(context: LoopContext, record: HoldRecord, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-escalate')(async (task) => {
    const posted = await task.use(settle(context.steps.postHoldEscalation({ record, now })));
    if (posted.kind !== 'ok' || !posted.value) {
      context.deps.log.event({
        event: 'hold-escalation-unposted',
        detail: { scope: record.scope, cause: record.cause },
      });
      return;
    }
    const stamp = isoOf(now);
    await task.use(
      updateHolds(context.cell, (holds) =>
        holds.map((each) => (sameHold(each, record) ? { ...each, escalatedAt: stamp } : each)),
      ),
    );
    holdEvent(context.deps.log, 'hold-escalated', record, { minutes: heldMinutes(record, now) });
  });
}

export function escalateAll(
  context: LoopContext,
  pending: readonly HoldRecord[],
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-escalate-all')(async (task) => {
    for (const record of pending) await task.use(escalateOne(context, record, now));
  });
}
