import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  AGENT_ERROR,
  MINUTE_MS,
  HALF_OPEN_CAUSES,
  dueHolds,
  holdLifted,
  holdPolicyOf,
  isoOf,
  messageOf,
  probeFailed,
  sameHold,
  vendorScopeOf,
} from '@better-effect/zf-model';
import type {
  BreakerConfig,
  DirectorState,
  HoldCause,
  HoldScope,
  HoldRecord,
  RunEndClass,
  RunnerHoldCause,
  SlotRecord,
  StateError,
} from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import { breakerHolds } from './breakers.ts';
import type { HoldStart } from './breakers.ts';
import { escalationPending, heldMinutes, holdEvent } from './hold-report.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { escalateAll, escalateMsOf, policyOf, probeAll, scopeBusy } from './hold-scheduling.ts';
import {
  coreDownHeld,
  failedRunsCleared,
  failedRunsLift,
  keyOf,
  temporaryRecord,
  withStarts,
} from './hold-state.ts';
import { FATAL_CLASSES } from './stop-policy.ts';
import type { ProbeResult } from './steps.ts';
import { PROBE_ENDED, waitKindOf } from './vendor-faults.ts';
import { erroredNow, vendorFaulty } from './hold-vendor-window.ts';
import type { WatchMemory } from './watch.ts';

const SCREEN_WINDOW_MS = 10 * MINUTE_MS;

export function startHolds(
  context: LoopContext,
  starts: readonly HoldStart[],
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-start')(async (task) => {
    if (starts.length === 0) return;
    const before = holdsOf(context.cell.get());
    await task.use(context.cell.update((state) => withStarts(state, starts, context, now)));
    for (const record of holdsOf(context.cell.get())) {
      const fresh = starts.some((start) => sameHold(record, start));
      if (fresh && !before.some((each) => sameHold(each, record))) {
        holdEvent(context.deps.log, 'hold-start', record);
      }
    }
  });
}

export function breakerStep(context: LoopContext, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-breakers')(async (task) => {
    await task.use(failedRunsLift(context, now));
    const starts = breakerHolds({
      state: context.cell.get(),
      now,
      limits: context.knowledge.limits,
      breakers: context.plan.config.breakers,
    });
    await task.use(startHolds(context, starts, now));
  });
}

export function quietHolds(
  state: DirectorState,
  now: number,
  breakers: BreakerConfig,
): readonly HoldRecord[] {
  return holdsOf(state).filter((record) => {
    if (!record.probing || !HALF_OPEN_CAUSES.includes(record.cause)) return false;
    const since = Date.parse(record.nextProbeAt);
    const quiet = Number.isNaN(since) || now - since >= breakers.probeQuietMinutes * MINUTE_MS;
    return quiet && !scopeBusy(state, record);
  });
}

export function launchHoldProbes(context: LoopContext, memory: LoopMemory): void {
  if (memory.holdTask !== undefined || memory.signal.kind === 'now') return;
  const now = context.deps.clock.now();
  const state = context.cell.get();
  const { breakers } = context.plan.config;
  const due = dueHolds(holdsOf(state), now, policyOf(breakers));
  const quiet = quietHolds(state, now, breakers);
  const pending = due.filter((record) => escalationPending(record, now, escalateMsOf(context)));
  if (due.length === 0 && quiet.length === 0) return;
  memory.holdTask = memory.spawn(
    op('loop-holds')(async (task) => {
      const probed = await task.use(
        settle(
          op<{ errors: StateError }>('loop-holds-work')(async (inner) => {
            await inner.use(probeAll(context, memory, due, quiet, now));
            const still = holdsOf(context.cell.get()).filter((record) =>
              pending.some((each) => sameHold(each, record)),
            );
            await inner.use(escalateAll(context, still, now));
          }),
        ),
      );
      if (probed.kind === 'failure' || probed.kind === 'defect') {
        context.deps.log.warn(`contribute: a hold probe step failed: ${messageOf(probed)}`);
      }
      memory.holdTask = undefined;
    }),
  );
}

export interface EndFacts {
  readonly slot: string;
  readonly vendor: string;
  readonly class: RunEndClass;
  readonly cause?: string | undefined;
}

function failsProbe(cause: HoldCause, kind: RunEndClass): boolean {
  if (cause === 'environment' || cause === 'provider-limited') return kind === 'environment';
  return kind === 'model';
}

function inScope(record: HoldRecord, end: EndFacts): boolean {
  return (
    record.scope === 'runner' ||
    record.scope === vendorScopeOf(end.vendor) ||
    record.scope === `slot:${end.slot}`
  );
}

export function settleHalfOpen(
  holds: readonly HoldRecord[],
  end: EndFacts,
  now: number,
  breakers: BreakerConfig,
): readonly HoldRecord[] {
  let next = holds;
  for (const record of holds) {
    const open = record.probing && HALF_OPEN_CAUSES.includes(record.cause);
    if (!open || !inScope(record, end) || end.class === 'person') continue;
    if (end.cause === AGENT_ERROR) continue;
    if (end.class === 'none') {
      next = holdLifted(next, keyOf(record));
    } else if (failsProbe(record.cause, end.class)) {
      const policy = holdPolicyOf(breakers, record.scope, record.cause);
      const evidence = `${PROBE_ENDED}${end.class}`;
      next = probeFailed(next, { ...keyOf(record), evidence, now, policy });
    }
  }
  return next;
}

export function settleEnd(
  ports: { readonly state: StateCell; readonly log: Log; readonly breakers: BreakerConfig },
  end: EndFacts,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-settle-end')(async (task) => {
    const before = holdsOf(ports.state.get());
    await task.use(
      updateHolds(ports.state, (holds) => settleHalfOpen(holds, end, now, ports.breakers)),
    );
    await task.use(failedRunsCleared(ports.state, before));
    const after = holdsOf(ports.state.get());
    for (const record of before) {
      const kept = after.find((each) => sameHold(each, record));
      if (kept === undefined) {
        const kind = record.scope.startsWith('slot:') ? 'slot-unparked' : 'hold-lifted';
        holdEvent(ports.log, kind, record, { minutes: heldMinutes(record, now) });
      } else if (kept.attempt !== record.attempt) {
        holdEvent(ports.log, 'hold-probe', kept, { kind: 'failed' });
      }
    }
  });
}

const FATAL_HOLD: Readonly<Record<string, RunnerHoldCause>> = Object.freeze({
  'credentials-lost': 'credentials',
  'permission-denied': 'permission',
  'runner-fault': 'runner-fault',
});

export function fatalStep(
  context: LoopContext,
  memory: LoopMemory,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-fatal')(async (task) => {
    const fatal = memory.fatal;
    if (fatal === undefined) return;
    memory.fatal = undefined;
    const cause = FATAL_HOLD[fatal];
    if (cause === undefined || !FATAL_CLASSES.includes(fatal)) return;
    const probed = await task.use(
      settle(context.steps.probeHold({ record: temporaryRecord(cause, now), now })),
    );
    if (probed.kind === 'aborted') return;
    const result: ProbeResult =
      probed.kind === 'ok'
        ? probed.value
        : { kind: 'failed', evidence: `probe-defect: ${messageOf(probed)}` };
    if (result.kind !== 'failed') {
      context.deps.log.event({ event: 'fatal-not-confirmed', detail: { class: fatal } });
      return;
    }
    const evidence = `${fatal} confirmed: ${result.evidence}`;
    await task.use(startHolds(context, [{ scope: 'runner', cause, evidence }], now));
  });
}

export function coreIsHeld(context: LoopContext): boolean {
  return coreDownHeld(context.cell.get());
}

export function coreDownStep(
  context: LoopContext,
  evidence: string | undefined,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-core-down')(async (task) => {
    if (evidence === undefined || coreDownHeld(context.cell.get())) return;
    await task.use(startHolds(context, [{ scope: 'runner', cause: 'core-down', evidence }], now));
  });
}

function startedState(context: LoopContext, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-state-unwritable')(async (task) => {
    const health = context.cell.health();
    if (health.kind === 'ok') return;
    const held = holdsOf(context.cell.get()).some(
      (record) => record.scope === 'runner' && record.cause === 'state-unwritable',
    );
    if (held) return;
    const evidence = health.error;
    await task.use(
      startHolds(context, [{ scope: 'runner', cause: 'state-unwritable', evidence }], now),
    );
  });
}

export function faultStep(context: LoopContext, memory: LoopMemory): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-fault')(async (task) => {
    const now = context.deps.clock.now();
    await task.use(startedState(context, now));
    const { fault } = memory;
    if (fault === undefined) return;
    memory.fault = undefined;
    if (context.cell.health().kind === 'ok') {
      context.deps.log.event({
        event: 'tick-step-failed',
        detail: { step: fault.slice(0, 300), inRow: 0 },
      });
    }
  });
}

export function teamStopStep(
  context: LoopContext,
  line: string | undefined,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-team-stop')(async (task) => {
    if (line === undefined) return;
    const held = holdsOf(context.cell.get()).some(
      (record) => record.scope === 'runner' && record.cause === 'team-stop',
    );
    if (held) return;
    await task.use(
      startHolds(context, [{ scope: 'runner', cause: 'team-stop', evidence: line }], now),
    );
  });
}

export function dueNowFor(
  holds: readonly HoldRecord[],
  cause: HoldCause,
  harness: string,
  state: DirectorState,
  now: number,
): readonly HoldRecord[] {
  const slots = state.slots.filter((slot) => slot.harness === harness).map((slot) => slot.slot);
  return holds.map((record) =>
    record.cause === cause && slots.some((slot) => record.scope === `slot:${slot}`)
      ? { ...record, nextProbeAt: isoOf(now) }
      : record,
  );
}

function sessionErrorStep(
  context: LoopContext,
  memory: LoopMemory,
  scope: HoldScope,
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-session-error')(async (task) => {
    const { vendorAgentErrorSlots, vendorAgentErrorWindowMinutes } = context.plan.config.breakers;
    const slots = erroredNow(context, memory, scope, now);
    if (slots.length < vendorAgentErrorSlots) return;
    const evidence = `${AGENT_ERROR} on ${String(slots.length)} slots in ${String(vendorAgentErrorWindowMinutes)} minutes`;
    await task.use(startHolds(context, [{ scope, cause: 'provider-limited', evidence }], now));
  });
}

export function providerStep(
  context: LoopContext,
  memory: LoopMemory,
  input: {
    readonly slot: SlotRecord;
    readonly before: WatchMemory | undefined;
    readonly after: WatchMemory;
  },
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-provider')(async (task) => {
    const was = waitKindOf(input.before);
    const is = waitKindOf(input.after);
    if (was === is) return;
    const scope = vendorScopeOf(input.slot.vendor);
    const now = context.deps.clock.now();
    if (is === 'provider') {
      const evidence = input.after.providerSaid ?? 'provider-wait';
      await task.use(startHolds(context, [{ scope, cause: 'provider-limited', evidence }], now));
      return;
    }
    if (is === 'session') {
      await task.use(sessionErrorStep(context, memory, scope, now));
      return;
    }
    if (!vendorFaulty(context, memory, scope, now)) await task.use(liftVendor(context, scope, now));
  });
}

export function vendorAnswered(
  context: LoopContext,
  memory: LoopMemory,
  slot: SlotRecord,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-vendor-answered')(async (task) => {
    const scope = vendorScopeOf(slot.vendor);
    const now = context.deps.clock.now();
    memory.vendorGoodAt.set(scope, now);
    await task.use(liftVendor(context, scope, now, { goodTurnOf: slot.slot }));
  });
}

function liftVendor(
  context: LoopContext,
  scope: HoldScope,
  now: number,
  extra: Readonly<Record<string, string>> = {},
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-lift-vendor')(async (task) => {
    const open = holdsOf(context.cell.get()).find(
      (record) => record.scope === scope && record.cause === 'provider-limited',
    );
    if (open === undefined) return;
    await task.use(updateHolds(context.cell, (holds) => holdLifted(holds, keyOf(open))));
    holdEvent(context.deps.log, 'hold-lifted', open, {
      minutes: heldMinutes(open, now),
      ...extra,
    });
  });
}

export function harnessScreenStep(context: LoopContext, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-harness-screen')(async (task) => {
    const state = context.cell.get();
    const holds = holdsOf(state);
    const parked = holds.filter((record) => record.cause === 'start-screen');
    const harnesses = new Set(
      state.slots
        .filter((slot) => parked.some((record) => record.scope === `slot:${slot.slot}`))
        .map((slot) => slot.harness),
    );
    for (const harness of harnesses) {
      const mine = parked.filter((record) => {
        const owner = state.slots.find((slot) => record.scope === `slot:${slot.slot}`);
        return owner?.harness === harness;
      });
      const times = mine
        .map((record) => Date.parse(record.since))
        .filter((at) => !Number.isNaN(at));
      const close =
        times.length >= 2 && Math.max(...times) - Math.min(...times) <= SCREEN_WINDOW_MS;
      const scope: HoldScope = `vendor:${harness}`;
      const known = holds.some(
        (record) => record.scope === scope && record.cause === 'harness-screen',
      );
      if (!close || known) continue;
      const evidence = `${String(mine.length)} slots of ${harness} wait on a start screen`;
      await task.use(startHolds(context, [{ scope, cause: 'harness-screen', evidence }], now));
    }
  });
}
