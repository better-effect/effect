import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_START, failLine, messageOf, runnerHeld } from '@better-effect/zf-model';
import type { DirectorState, StateError } from '@better-effect/zf-model';
import type { SlotReport } from '@better-effect/zf-sessions';
import { holdsOf } from '@better-effect/zf-state';
import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';
import { claimOnReady, claimSoon, launchClaim, launchFree } from './loop-work.ts';
import { ensureSlotsRetrying } from './start-retry.ts';
import type { Ensured } from './start-retry.ts';
import { noteStartTiming } from './start-timing.ts';
import { refreshHeld } from './tracker-share.ts';

export const KEEP_LEASE_MS = 900_000;
export const START_LINE_KEY = 'start-line';
export const LEFT_LATEST_TICK = 4;
const WHY_LIMIT = 300;

const NO_SLOT_LINE = 'contribute: no slot is usable yet; the runner tries the starts again';

export function claimFirstMay(context: LoopContext, downMs: number): Op<boolean> {
  return op('claim-first-may')(async (task) => {
    const { config } = context.plan;
    const state = context.cell.get();
    if (!(config.start ?? DEFAULT_START).claimFirst || context.plan.flags.dryRun) return false;
    if (state.hold !== null || runnerHeld(holdsOf(state))) return false;
    if (downMs > context.knowledge.limits.lease) return false;
    const stop = await task.use(settle(context.deps.files.stop.read()));
    return stop.kind === 'ok' && stop.value === undefined;
  });
}

function usable(reports: readonly SlotReport[]): boolean {
  return reports.some((report) => report.start === 'ready' || report.start === 'reused');
}

export function openSlots(context: LoopContext, memory: LoopMemory): Op<Ensured, StateError> {
  return op<{ errors: StateError }>('loop-open-slots')(async (task) => {
    const { log } = context.deps;
    const found = await task.use(settle(context.core.instanceID()));
    memory.coreID = found.kind === 'ok' ? found.value : undefined;
    await task.use(context.cell.update((state) => ({ ...state, coreId: memory.coreID ?? null })));
    const ensured = await task.use(ensureSlotsRetrying(context, memory));
    if (ensured.kind === 'end') return ensured;
    const { report } = ensured;
    memory.pending = report.pendingChange;
    memory.retiring = report.retiring;
    for (const warning of report.warnings) log.warn(warning);
    if (!usable(report.reports)) log.warn(NO_SLOT_LINE);
    return ensured;
  });
}

function timed<A, E>(
  context: LoopContext,
  memory: LoopMemory,
  step: string,
  work: Op<A, E>,
): Op<A, E> {
  return op<{ errors: E }>(`claim-first-${step}`)(async (task) => {
    const from = context.deps.clock.now();
    const value = await task.use(work);
    noteStartTiming(context, memory, step, {}, from);
    return value;
  });
}

function openThenClaim(context: LoopContext, memory: LoopMemory): Op<Ensured, StateError> {
  return op<{ errors: StateError }>('claim-first-open')(async (task) => {
    const ensured = await task.use(openSlots(context, memory));
    if (ensured.kind !== 'ready') return ensured;
    if (claimOnReady(context)) {
      launchFree(context, memory);
      claimSoon(context, memory);
    } else launchClaim(context, memory);
    return ensured;
  });
}

function startLineOf(
  context: LoopContext,
  memory: LoopMemory,
  line: { readonly reports: readonly SlotReport[]; readonly previous: DirectorState | undefined },
): Op<void> {
  return op('claim-first-start-line')(async (task) => {
    const posted = await task.use(
      settle(context.steps.postStartLine({ ...line, liftHold: false })),
    );
    if (posted.kind === 'ok') return;
    memory.startLinePending = true;
    context.deps.log.event({
      event: 'start-line-later',
      detail: { why: failLine(messageOf(posted), '').slice(0, WHY_LIMIT) },
    });
  });
}

export function setupClaimFirst(
  context: LoopContext,
  memory: LoopMemory,
  previous: DirectorState | undefined,
): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('claim-first-setup')(async (task) => {
    const { steps, deps } = context;
    const running = new Set(
      context.cell.get().slots.flatMap((slot) => (slot.run === null ? [] : [slot.slot])),
    );
    if (steps.refreshBoard !== undefined) memory.spawn(steps.refreshBoard());
    const { held, ensured } = await task.use(
      all({
        held: timed(context, memory, 'claims-held', steps.holdAll({ keepMs: KEEP_LEASE_MS })),
        ensured: timed(context, memory, 'slots-open', openThenClaim(context, memory)),
        items: timed(context, memory, 'held-items', refreshHeld(context)),
      }),
    );
    if (ensured.kind === 'end') return ensured.end;
    const recoverFrom = deps.clock.now();
    const actions = await task.use(
      steps.recoverAll({
        now: deps.clock.now(),
        held: ensured.letGo ? new Set<string>() : held,
        only: running,
      }),
    );
    for (const action of actions) {
      deps.log.event({ slot: action.slot, event: `recover-${action.kind}` });
    }
    noteStartTiming(context, memory, 'runs-recovered', { runs: running.size }, recoverFrom);
    const { reports } = ensured.report;
    memory.claimFirst.left = () => startLineOf(context, memory, { reports, previous });
    return undefined;
  });
}

export function leftStep(memory: LoopMemory): void {
  const { left } = memory.claimFirst;
  if (left === undefined || memory.tasks.has(START_LINE_KEY)) return;
  if (memory.signal.kind !== 'none') return;
  if (memory.claimTask !== undefined && memory.tick < LEFT_LATEST_TICK) return;
  memory.claimFirst.left = undefined;
  memory.start(START_LINE_KEY, left());
}
