import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CHECK_LIMIT_MS, messageOf } from '@better-effect/zf-model';
import type { DirectorState, HoldCause, HoldRecord, StateError } from '@better-effect/zf-model';
import { holdsOf, slotOf, unparkSlot } from '@better-effect/zf-state';
import { showsDialog } from '@better-effect/zf-sessions';
import type { LoopContext, LoopMemory } from './loop-context.ts';
import { holdStands, resumption, scopeHolds } from './hold-state.ts';
import { jobsOfPlan, poolPlanOf } from './pool-plan.ts';
import type { ProbeResult } from './steps.ts';

const SCREEN_CAUSES: readonly HoldCause[] = Object.freeze([
  'start-screen',
  'blocked-dialog',
  'esc-withheld',
]);
const SCREEN_WAITING: readonly string[] = Object.freeze(['blocked', 'unknown']);
const FIRST_LINE_MAX = 120;

export type OwnResult = ProbeResult | { readonly kind: 'stale' };

const STALE: OwnResult = Object.freeze({ kind: 'stale' });

export function ownProbe(
  context: LoopContext,
  memory: LoopMemory,
  record: HoldRecord,
  now: number,
): Op<OwnResult, unknown> {
  if (record.cause === 'core-down') return coreProbe(context, memory);
  if (record.cause === 'state-unwritable') return stateProbe(context);
  if (record.cause === 'team-stop') return teamStopProbe(context, now);
  if (SCREEN_CAUSES.includes(record.cause)) return screenProbe(context, record);
  if (record.cause === 'harness-screen') return harnessScreenProbe(context, record);
  if (record.cause === 'harness-no-exit') return exitProbe(context, memory, record);
  if (record.cause === 'harness-left-out') return leftOutProbe(context, record);
  return context.steps.probeHold({ record, now });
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

function teamStopProbe(context: LoopContext, now: number): Op<ProbeResult> {
  return op('holds-team-stop-probe')(async (task) => {
    const line = await task.use(context.steps.readTeamStop({ now, full: true }));
    return line === undefined ? { kind: 'passed' } : { kind: 'failed', evidence: line };
  });
}

function firstLineOf(text: string): string {
  const line = text.split(/\r?\n/u).find((each) => each.trim() !== '') ?? '';
  return line.trim().slice(0, FIRST_LINE_MAX);
}

function slotNameOf(record: HoldRecord): string {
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

function resumeSlot(
  context: LoopContext,
  record: HoldRecord,
  seen: readonly HoldRecord[],
  session: 'not-started' | 'cleared',
): Op<OwnResult, StateError> {
  return op<{ errors: StateError }>('holds-resume-slot')(async (task): Promise<OwnResult> => {
    const { resume, told } = resumption(context);
    const live = { stands: false };
    const still = (state: DirectorState): boolean => {
      const held = scopeHolds(state, record);
      live.stands = held.length === seen.length && held.every((each) => holdStands(seen, each));
      return live.stands;
    };
    await task.use(unparkSlot(context.cell, { slot: slotNameOf(record), session, resume, still }));
    if (!live.stands) return STALE;
    told();
    return { kind: 'passed' };
  });
}

function standingScope(
  context: LoopContext,
  record: HoldRecord,
): readonly HoldRecord[] | undefined {
  const seen = scopeHolds(context.cell.get(), record);
  if (!holdStands(seen, record)) return undefined;
  return seen;
}

function screenProbe(context: LoopContext, record: HoldRecord): Op<OwnResult, StateError> {
  return op<{ errors: StateError }>('holds-screen-probe')(async (task): Promise<OwnResult> => {
    const seen = scopeHolds(context.cell.get(), record);
    if (!holdStands(seen, record)) return STALE;
    const screen = await task.use(screenOf(context, slotNameOf(record)));
    if (screen === undefined) return { kind: 'failed', evidence: 'the screen cannot be read' };
    if (!screen.gone) return { kind: 'failed', evidence: screen.line };
    return task.use(resumeSlot(context, record, seen, 'not-started'));
  });
}

function leftOutProbe(context: LoopContext, record: HoldRecord): Op<OwnResult, StateError> {
  return op<{ errors: StateError }>('holds-left-out-probe')(async (task): Promise<OwnResult> => {
    const slot = slotNameOf(record);
    const seen = standingScope(context, record);
    if (seen === undefined) return STALE;
    const harness = slotOf(context.cell.get(), slot)?.harness;
    const plugin = context.deps.harnesses.find((each) => each.id === harness);
    if (plugin === undefined) return { kind: 'failed', evidence: 'the harness is not known' };
    const kind = await task.use(settle(plugin.auth.loginKind()));
    if (kind.kind !== 'ok' || kind.value !== 'subscription') {
      return {
        kind: 'failed',
        evidence: `${plugin.id} login is ${kind.kind === 'ok' ? kind.value : 'not readable'}`,
      };
    }
    return task.use(resumeSlot(context, record, seen, 'not-started'));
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
    const screen = await task.use(screenOf(context, slotNameOf(first)));
    if (screen === undefined) return { kind: 'failed', evidence: 'the screen cannot be read' };
    return screen.gone ? { kind: 'passed' } : { kind: 'failed', evidence: screen.line };
  });
}

function exitProbe(
  context: LoopContext,
  memory: LoopMemory,
  record: HoldRecord,
): Op<OwnResult, StateError> {
  return op<{ errors: StateError }>('holds-exit-probe')(async (task): Promise<OwnResult> => {
    const seen = standingScope(context, record);
    if (seen === undefined) return STALE;
    const ended = await task.use(
      context.steps.endSession({
        slot: slotNameOf(record),
        next: undefined,
        deadline: undefined,
        coreId: memory.coreID,
      }),
    );
    if (ended === 'needs-person' || ended === 'deferred') {
      return { kind: 'failed', evidence: 'the harness does not exit' };
    }
    return task.use(resumeSlot(context, record, seen, 'cleared'));
  });
}
