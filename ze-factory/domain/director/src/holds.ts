import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  HALF_OPEN_CAUSES,
  boundedEvidence,
  dueHolds,
  holdLifted,
  holdPolicyOf,
  isoOf,
  messageOf,
  probeFailed,
  probeStarted,
  sameHold,
  startedHold,
} from '@better-effect/zf-model';
import type {
  BreakerConfig,
  DirectorState,
  HoldCause,
  HoldKey,
  HoldPolicy,
  HoldRecord,
  RunEndClass,
  RunnerHoldCause,
  StateError,
} from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import { breakerHolds, countersCleared } from './breakers.ts';
import type { HoldStart } from './breakers.ts';
import { heldMinutes, holdEvent } from './hold-report.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { FATAL_CLASSES } from './stop-policy.ts';
import type { ProbeResult } from './steps.ts';

const MINUTE_MS = 60_000;

function withStarts(
  state: DirectorState,
  starts: readonly HoldStart[],
  context: LoopContext,
  now: number,
): DirectorState {
  const { breakers } = context.plan.config;
  let holds = holdsOf(state);
  for (const start of starts) {
    holds = startedHold(holds, {
      scope: start.scope,
      cause: start.cause,
      evidence: start.evidence,
      now,
      policy: holdPolicyOf(breakers, start.scope, start.cause),
      ...(start.notBefore === undefined ? {} : { notBefore: start.notBefore }),
    });
  }
  return { ...state, holds, counters: countersCleared(state.counters, starts) };
}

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
    const starts = breakerHolds({
      state: context.cell.get(),
      now,
      limits: context.knowledge.limits,
      breakers: context.plan.config.breakers,
    });
    await task.use(startHolds(context, starts, now));
  });
}

function policyOf(breakers: BreakerConfig): (record: HoldRecord) => HoldPolicy {
  return (record) => holdPolicyOf(breakers, record.scope, record.cause);
}

function keyOf(record: HoldRecord): HoldKey {
  return { scope: record.scope, cause: record.cause };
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
      await task.use(updateHolds(context.cell, (holds) => holdLifted(holds, keyOf(record))));
      holdEvent(log, 'hold-lifted', record, { minutes: heldMinutes(record, now) });
      return;
    }
    if (result.kind === 'later') {
      const ceiling = now + policy.maxMs;
      await task.use(updateHolds(context.cell, later(record, Math.min(result.notBefore, ceiling))));
      return;
    }
    const evidence = boundedEvidence(result.evidence);
    await task.use(
      updateHolds(context.cell, (holds) =>
        probeFailed(holds, { ...keyOf(record), evidence, now, policy }),
      ),
    );
    const next = holdsOf(context.cell.get()).find((each) => sameHold(each, record));
    holdEvent(log, 'hold-probe', next ?? record, { kind: 'failed' });
  });
}

function probeOne(context: LoopContext, record: HoldRecord, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-probe-one')(async (task) => {
    if (HALF_OPEN_CAUSES.includes(record.cause)) {
      await task.use(updateHolds(context.cell, (holds) => probeStarted(holds, keyOf(record))));
      holdEvent(context.deps.log, 'hold-probe', record, { kind: 'half-open' });
      return;
    }
    const probed = await task.use(settle(context.steps.probeHold({ record, now })));
    if (probed.kind === 'aborted') return;
    const result: ProbeResult =
      probed.kind === 'ok'
        ? probed.value
        : { kind: 'failed', evidence: `probe-defect: ${messageOf(probed)}` };
    await task.use(applyResult(context, record, result, now));
  });
}

function scopeBusy(state: DirectorState, record: HoldRecord): boolean {
  return state.slots.some((slot) => {
    if (slot.role !== 'worker' || slot.run === null) return false;
    return (
      record.scope === 'runner' ||
      record.scope === `vendor:${slot.vendor}` ||
      record.scope === `slot:${slot.slot}`
    );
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

function probeAll(
  context: LoopContext,
  due: readonly HoldRecord[],
  quiet: readonly HoldRecord[],
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-probe-all')(async (task) => {
    for (const record of quiet) {
      await task.use(updateHolds(context.cell, (holds) => holdLifted(holds, keyOf(record))));
      holdEvent(context.deps.log, 'hold-lifted', record, {
        minutes: heldMinutes(record, now),
        quiet: true,
      });
    }
    for (const record of due) await task.use(probeOne(context, record, now));
  });
}

export function launchHoldProbes(context: LoopContext, memory: LoopMemory): void {
  if (memory.holdTask !== undefined || memory.signal.kind === 'now') return;
  const now = context.deps.clock.now();
  const state = context.cell.get();
  const { breakers } = context.plan.config;
  const due = dueHolds(holdsOf(state), now, policyOf(breakers));
  const quiet = quietHolds(state, now, breakers);
  if (due.length === 0 && quiet.length === 0) return;
  memory.holdTask = memory.spawn(
    op('loop-holds')(async (task) => {
      const probed = await task.use(settle(probeAll(context, due, quiet, now)));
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
}

function failsProbe(cause: HoldCause, kind: RunEndClass): boolean {
  if (cause === 'environment' || cause === 'provider-limited') return kind === 'environment';
  return kind === 'model';
}

function inScope(record: HoldRecord, end: EndFacts): boolean {
  return (
    record.scope === 'runner' ||
    record.scope === `vendor:${end.vendor}` ||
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
    if (end.class === 'none') {
      next = holdLifted(next, keyOf(record));
    } else if (failsProbe(record.cause, end.class)) {
      const policy = holdPolicyOf(breakers, record.scope, record.cause);
      const evidence = `the probe run ended as ${end.class}`;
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
    const after = holdsOf(ports.state.get());
    for (const record of before) {
      const kept = after.find((each) => sameHold(each, record));
      if (kept === undefined) {
        holdEvent(ports.log, 'hold-lifted', record, { minutes: heldMinutes(record, now) });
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

function temporaryRecord(cause: RunnerHoldCause, now: number): HoldRecord {
  return {
    scope: 'runner',
    cause,
    since: isoOf(now),
    attempt: 1,
    nextProbeAt: isoOf(now),
    probing: false,
    evidence: '',
    escalatedAt: null,
  };
}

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
