import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  CODE_HARNESS,
  CODE_MODEL,
  isCodeHarness,
  holdLifted,
  holdPolicyOf,
  isoOf,
  sameHold,
  startedHold,
} from '@better-effect/zf-model';
import type {
  DirectorState,
  HoldKey,
  HoldRecord,
  RunnerHoldCause,
  SlotRecord,
  StateError,
} from '@better-effect/zf-model';
import { holdsOf, updateHolds } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import { countersCleared, failedRunsPassed } from './breakers.ts';
import type { HoldStart } from './breakers.ts';
import { heldMinutes, holdEvent } from './hold-report.ts';
import type { LoopContext } from './loop-context.ts';
import { jobsOfPlan } from './pool-plan.ts';

function resumedSlot(context: LoopContext, slot: SlotRecord): SlotRecord {
  if (
    slot.role === 'worker' ||
    slot.phase !== 'free' ||
    (slot.run !== null && slot.run.state !== 'job') ||
    isCodeHarness(slot.harness)
  )
    return slot;
  const { plan } = context;
  if (!jobsOfPlan(plan).includes(slot.role)) return slot;
  const job = plan.answer.jobs.find((line) => line.job === slot.role);
  if (job === undefined || !isCodeHarness(job.harness)) return slot;
  return {
    ...slot,
    harness: CODE_HARNESS,
    vendor: CODE_HARNESS,
    model: CODE_MODEL,
    terminal: null,
    session: { state: 'cleared', startedIn: null, lastTryAt: null, clearedAt: null },
  };
}

export interface Resumption {
  readonly resume: (slot: SlotRecord) => SlotRecord;
  readonly told: () => void;
}

export function resumption(context: LoopContext): Resumption {
  const left: { readonly slot: string; readonly terminal: string }[] = [];
  return {
    resume: (slot) => {
      const next = resumedSlot(context, slot);
      if (next !== slot && slot.terminal !== null) {
        left.push({ slot: slot.slot, terminal: slot.terminal.name });
      }
      return next;
    },
    told: () => {
      for (const { slot, terminal } of left) {
        context.deps.log.event({ slot, event: 'terminal-left', detail: { terminal } });
      }
    },
  };
}

export function holdStands(holds: readonly HoldRecord[], record: HoldRecord): boolean {
  return holds.some((each) => sameHold(each, record) && each.since === record.since);
}

export function scopeHolds(state: DirectorState, record: HoldRecord): readonly HoldRecord[] {
  return holdsOf(state).filter((each) => each.scope === record.scope);
}

export function withStarts(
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

function failedRunsRecord(holds: readonly HoldRecord[]): HoldRecord | undefined {
  return holds.find((record) => record.scope === 'runner' && record.cause === 'failed-runs');
}

export function failedRunsLift(context: LoopContext, now: number): Op<void, StateError> {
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

export function failedRunsCleared(
  cell: StateCell,
  before: readonly HoldRecord[],
): Op<void, StateError> {
  return op<{ errors: StateError }>('holds-failed-runs-clear')(async (task) => {
    const wasHeld = failedRunsRecord(before) !== undefined;
    if (!wasHeld || failedRunsRecord(holdsOf(cell.get())) !== undefined) return;
    await task.use(
      cell.update((state) => ({ ...state, counters: { ...state.counters, failedAt: [] } })),
    );
  });
}

export function keyOf(record: HoldRecord): HoldKey {
  return { scope: record.scope, cause: record.cause };
}

export function temporaryRecord(cause: RunnerHoldCause, now: number): HoldRecord {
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

export function coreDownHeld(state: DirectorState): boolean {
  return holdsOf(state).some((record) => record.scope === 'runner' && record.cause === 'core-down');
}
