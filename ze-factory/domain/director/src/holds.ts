import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_LIMIT } from '@better-effect/zf-model';
import {
  AGENT_ERROR,
  CHECK_LIMIT_MS,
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
  sessionErrored,
  startedHold,
  vendorScopeOf,
} from '@better-effect/zf-model';
import type {
  BreakerConfig,
  DirectorState,
  HoldCause,
  HoldKey,
  HoldPolicy,
  HoldScope,
  HoldRecord,
  RunEndClass,
  RunnerHoldCause,
  SlotRecord,
  StateError,
} from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import { holdsOf, patchSlot, unparkSlot, updateHolds } from '@better-effect/zf-state';
import { showsDialog } from '@better-effect/zf-sessions';
import type { StateCell } from '@better-effect/zf-state';
import { breakerHolds, countersCleared, failedRunsPassed } from './breakers.ts';
import type { HoldStart } from './breakers.ts';
import { escalationPending, heldMinutes, holdEvent } from './hold-report.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { jobsOfPlan, poolPlanOf } from './pool-plan.ts';
import { FATAL_CLASSES } from './stop-policy.ts';
import type { ProbeResult } from './steps.ts';
import { PROBE_ENDED, erroredSlots, providerWaiting, waitKindOf } from './vendor-faults.ts';
import type { WatchMemory } from './watch.ts';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const SCREEN_CAUSES: readonly HoldCause[] = Object.freeze([
  'start-screen',
  'blocked-dialog',
  'esc-withheld',
]);
const SCREEN_WAITING: readonly string[] = Object.freeze(['blocked', 'unknown']);
const FIRST_LINE_MAX = 120;
const LATER_MS = 15 * MINUTE_MS;
const SCREEN_WINDOW_MS = 10 * MINUTE_MS;
const PROBE_RESET: readonly HoldCause[] = Object.freeze(['model-failures', 'job-passes']);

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

function failedRunsRecord(holds: readonly HoldRecord[]): HoldRecord | undefined {
  return holds.find((record) => record.scope === 'runner' && record.cause === 'failed-runs');
}

function failedRunsLift(context: LoopContext, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-failed-runs-lift')(async (task) => {
    const state = context.cell.get();
    const record = failedRunsRecord(holdsOf(state));
    if (record === undefined || !failedRunsPassed(state, now, context.knowledge.limits)) return;
    await task.use(updateHolds(context.cell, (holds) => holdLifted(holds, keyOf(record))));
    holdEvent(context.deps.log, 'hold-lifted', record, {
      minutes: heldMinutes(record, now),
      window: true,
    });
  });
}

function failedRunsCleared(cell: StateCell, before: readonly HoldRecord[]): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-failed-runs-clear')(async (task) => {
    const wasHeld = failedRunsRecord(before) !== undefined;
    if (!wasHeld || failedRunsRecord(holdsOf(cell.get())) !== undefined) return;
    await task.use(
      cell.update((state) => ({ ...state, counters: { ...state.counters, failedAt: [] } })),
    );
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
      const kind = record.scope.startsWith('slot:') ? 'slot-unparked' : 'hold-lifted';
      holdEvent(log, kind, record, { minutes: heldMinutes(record, now) });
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

function halfOpen(
  held: SlotRecord,
  cause: HoldRecord['cause'],
  limit: number,
): Pick<SlotRecord, 'failedInRow' | 'repeatedCause'> {
  if (!PROBE_RESET.includes(cause)) return { failedInRow: held.failedInRow };
  if (limit !== NO_LIMIT) return { failedInRow: limit - 1 };
  return { failedInRow: held.failedInRow, repeatedCause: null };
}

function openSlot(context: LoopContext, record: HoldRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-open-slot')(async (task) => {
    if (!record.scope.startsWith('slot:')) return;
    const slot = record.scope.slice('slot:'.length);
    const { limits } = context.knowledge;
    const limit = record.cause === 'job-passes' ? limits.failedPasses : limits.failedRuns.slotInRow;
    await task.use(
      patchSlot(context.cell, slot, (held) => ({
        ...held,
        ...halfOpen(held, record.cause, limit),
        session:
          held.session.state === 'needs-person'
            ? { ...held.session, state: 'cleared' }
            : held.session,
      })),
    );
  });
}

function ownProbe(
  context: LoopContext,
  memory: LoopMemory,
  record: HoldRecord,
  now: number,
): Op<ProbeResult, unknown> {
  if (record.cause === 'core-down') return coreProbe(context, memory);
  if (record.cause === 'state-unwritable') return stateProbe(context);
  if (record.cause === 'team-stop') return teamStopProbe(context, now);
  if (SCREEN_CAUSES.includes(record.cause)) return screenProbe(context, record);
  if (record.cause === 'harness-screen') return harnessScreenProbe(context, record);
  if (record.cause === 'harness-no-exit') return exitProbe(context, memory, record);
  if (record.cause === 'harness-left-out') return leftOutProbe(context, record);
  return context.steps.probeHold({ record, now });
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
      await task.use(updateHolds(context.cell, (holds) => probeStarted(holds, keyOf(record))));
      await task.use(openSlot(context, record));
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
      (record.scope === vendorScopeOf(slot.vendor) && !sessionErrored(slot.run)) ||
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

function escalateMsOf(context: LoopContext): number {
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

function escalateAll(
  context: LoopContext,
  pending: readonly HoldRecord[],
  now: number,
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-escalate-all')(async (task) => {
    for (const record of pending) await task.use(escalateOne(context, record, now));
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

function coreDownHeld(state: DirectorState): boolean {
  return holdsOf(state).some((record) => record.scope === 'runner' && record.cause === 'core-down');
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

function coreProbe(context: LoopContext, memory: LoopMemory): Op<ProbeResult, StateError> {
  return op<{ errors: StateError }>('holds-core-probe')(async (task) => {
    const asked = await task.use(settle(timeout(context.core.answers(), CHECK_LIMIT_MS)));
    if (asked.kind !== 'ok' || !asked.value) {
      return { kind: 'failed', evidence: `${context.core.name} does not answer` };
    }
    const read = await task.use(settle(timeout(context.core.instanceID(), CHECK_LIMIT_MS)));
    if (read.kind !== 'ok') {
      return { kind: 'failed', evidence: `${context.core.name} gives no id: ${messageOf(read)}` };
    }
    memory.coreDownSince = undefined;
    if (read.value === memory.coreID) return { kind: 'passed' };
    const from = memory.coreID ?? null;
    memory.coreID = read.value;
    await task.use(context.cell.update((state) => ({ ...state, coreId: read.value ?? null })));
    context.deps.log.event({ event: 'core-changed', detail: { from, to: read.value ?? null } });
    const { plan } = context;
    const ensured = await task.use(
      settle(
        context.steps.ensureSlots({
          answer: poolPlanOf(plan).answer,
          coreId: memory.coreID,
          jobs: jobsOfPlan(plan),
        }),
      ),
    );
    if (ensured.kind !== 'ok') {
      return { kind: 'failed', evidence: `the slots are not ready: ${messageOf(ensured)}` };
    }
    for (const warning of ensured.value.warnings) context.deps.log.warn(warning);
    return { kind: 'passed' };
  });
}

function stateProbe(context: LoopContext): Op<ProbeResult> {
  return op('holds-state-probe')(async (task) => {
    await task.use(settle(context.cell.update((state) => ({ ...state }))));
    const health = context.cell.health();
    return health.kind === 'ok' ? { kind: 'passed' } : { kind: 'failed', evidence: health.error };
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

function teamStopProbe(context: LoopContext, now: number): Op<ProbeResult> {
  return op('holds-team-stop-probe')(async (task) => {
    const line = await task.use(context.steps.readTeamStop({ now, full: true }));
    return line === undefined ? { kind: 'passed' } : { kind: 'failed', evidence: line };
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

function firstLineOf(text: string): string {
  const line = text.split(/\r?\n/u).find((each) => each.trim() !== '') ?? '';
  return line.trim().slice(0, FIRST_LINE_MAX);
}

function slotOf(record: HoldRecord): string {
  return record.scope.slice('slot:'.length);
}

interface Screen {
  readonly gone: boolean;
  readonly line: string;
}

function screenOf(context: LoopContext, slot: string): Op<Screen | undefined> {
  return op('holds-screen-read')(async (task) => {
    const read = await task.use(settle(timeout(context.core.read(slot), CHECK_LIMIT_MS)));
    if (read.kind !== 'ok') return undefined;
    const found = await task.use(settle(timeout(context.core.agent(slot), CHECK_LIMIT_MS)));
    const status = found.kind === 'ok' ? found.value?.status : undefined;
    const waiting = status !== undefined && SCREEN_WAITING.includes(status);
    return { gone: !showsDialog(read.value) && !waiting, line: firstLineOf(read.value) };
  });
}

function screenProbe(context: LoopContext, record: HoldRecord): Op<ProbeResult, StateError> {
  return op<{ errors: StateError }>('holds-screen-probe')(async (task) => {
    const slot = slotOf(record);
    const screen = await task.use(screenOf(context, slot));
    if (screen === undefined) return { kind: 'failed', evidence: 'the screen cannot be read' };
    if (!screen.gone) return { kind: 'failed', evidence: screen.line };
    await task.use(unparkSlot(context.cell, { slot, session: 'not-started' }));
    return { kind: 'passed' };
  });
}

function leftOutProbe(context: LoopContext, record: HoldRecord): Op<ProbeResult, StateError> {
  return op<{ errors: StateError }>('holds-left-out-probe')(async (task) => {
    const slot = slotOf(record);
    const harness = context.cell.get().slots.find((each) => each.slot === slot)?.harness;
    const plugin = context.deps.harnesses.find((each) => each.id === harness);
    if (plugin === undefined) return { kind: 'failed', evidence: 'the harness is not known' };
    const kind = await task.use(settle(plugin.auth.loginKind()));
    if (kind.kind !== 'ok' || kind.value !== 'subscription') {
      return {
        kind: 'failed',
        evidence: `${plugin.id} login is ${kind.kind === 'ok' ? kind.value : 'not readable'}`,
      };
    }
    await task.use(unparkSlot(context.cell, { slot, session: 'not-started' }));
    return { kind: 'passed' };
  });
}

function harnessScreenProbe(context: LoopContext, record: HoldRecord): Op<ProbeResult> {
  return op('holds-harness-screen-probe')(async (task) => {
    const harness = record.scope.slice('vendor:'.length);
    const state = context.cell.get();
    const first = holdsOf(state).find((each) => {
      const owner = state.slots.find((slot) => each.scope === `slot:${slot.slot}`);
      return each.cause === 'start-screen' && owner?.harness === harness;
    });
    if (first === undefined) return { kind: 'passed' };
    const screen = await task.use(screenOf(context, slotOf(first)));
    if (screen === undefined) return { kind: 'failed', evidence: 'the screen cannot be read' };
    return screen.gone ? { kind: 'passed' } : { kind: 'failed', evidence: screen.line };
  });
}

function exitProbe(
  context: LoopContext,
  memory: LoopMemory,
  record: HoldRecord,
): Op<ProbeResult, StateError> {
  return op<{ errors: StateError }>('holds-exit-probe')(async (task) => {
    const slot = slotOf(record);
    const ended = await task.use(
      context.steps.endSession({
        slot,
        next: undefined,
        deadline: undefined,
        coreId: memory.coreID,
      }),
    );
    if (ended === 'needs-person' || ended === 'deferred') {
      return { kind: 'failed', evidence: 'the harness does not exit' };
    }
    await task.use(unparkSlot(context.cell, { slot, session: 'cleared' }));
    return { kind: 'passed' };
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

function vendorFaulty(
  context: LoopContext,
  memory: LoopMemory,
  scope: HoldScope,
  now: number,
): boolean {
  const facts = { state: context.cell.get(), watch: memory.watch, scope };
  const { vendorAgentErrorSlots } = context.plan.config.breakers;
  return (
    providerWaiting(facts) ||
    erroredNow(context, memory, scope, now).length >= vendorAgentErrorSlots
  );
}

function erroredNow(
  context: LoopContext,
  memory: LoopMemory,
  scope: HoldScope,
  now: number,
): readonly string[] {
  return erroredSlots(
    { state: context.cell.get(), watch: memory.watch, scope },
    {
      now,
      windowMs: context.plan.config.breakers.vendorAgentErrorWindowMinutes * MINUTE_MS,
      goodAt: memory.vendorGoodAt.get(scope),
    },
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
