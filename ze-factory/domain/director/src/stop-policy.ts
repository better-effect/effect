import { NO_STOP } from './loop-context.ts';
import { stopOrderOf } from '@better-effect/zf-process-rules';
import { GATE_FAULT_LIMIT, isoOf, RUNNER_FAULT_CLASS, startedAtOf } from '@better-effect/zf-model';
import type {
  DirectorState,
  EndReason,
  Hold,
  HoldBy,
  RunRecord,
  SlotPhase,
  SlotRecord,
  StopKind,
} from '@better-effect/zf-model';
import type { EndLineInput } from '@better-effect/zf-jobs';
import type { LiveClaim, RunSummary, StopKindInput, StopSignal } from './steps.ts';

export const STATUS_EVERY_MS = 60_000;
export const ESC_WAIT_MS = 10_000;
export const CLEAR_BUDGET_MS = 60_000;
export const RELEASE_BUDGET_MS = 120_000;
export const RELEASE_REPEAT_MS = 10_000;
export const SIGNAL_POLL_MS = 250;
export const HURRY_STEP_MS = 5_000;
export const FAILED_WINDOW_MS = 1_800_000;
export const FAILED_LIMIT = 6;
export const SLOT_FAILED_LIMIT = 3;
export const FATAL_CLASSES: readonly string[] = Object.freeze([
  'credentials-lost',
  'permission-denied',
  RUNNER_FAULT_CLASS,
]);
export { STOP_CAUSE } from '@better-effect/zf-model';

const RANK: Readonly<Record<StopKind, number>> = Object.freeze({ none: 0, drain: 1, now: 2 });
const MINUTE_MS = 60_000;

export { NO_STOP };

function fileSignal(stopFile: string | undefined): StopSignal | undefined {
  if (stopFile === undefined) return undefined;
  const words = stopFile.trim().split(/\s+/u);
  const flagged = words[1] === 'flag';
  return {
    kind: words[0] === 'now' ? 'now' : 'drain',
    by: flagged ? 'stop-flag' : 'stop-file',
    reason: words[0] === 'now' ? 'now' : 'drain',
    why: flagged ? 'pnpm contribute --stop' : 'the stop file',
  };
}

function signalOf(counted: number): StopSignal | undefined {
  if (counted === 0) return undefined;
  const now = counted >= 2;
  return {
    kind: now ? 'now' : 'drain',
    by: 'sigint',
    reason: now ? 'now' : 'drain',
    why: now ? 'a second signal' : 'a signal',
  };
}

export function stopKind(input: StopKindInput): StopSignal {
  const found: (StopSignal | undefined)[] = [
    input.previous,
    signalOf(input.signals.sigint + input.signals.sigterm),
    fileSignal(input.stopFile),
    input.teamStop === undefined
      ? undefined
      : { kind: 'drain', by: 'sweep-log', reason: 'drain', why: input.teamStop },
    input.onceDone
      ? { kind: 'drain', by: undefined, reason: 'once', why: 'every slot did its run' }
      : undefined,
  ];
  let best: StopSignal = NO_STOP;
  for (const each of found) {
    if (each !== undefined && RANK[each.kind] > RANK[best.kind]) best = each;
  }
  return best;
}

export function onceDone(
  state: DirectorState,
  once: boolean,
  idleSeen: ReadonlySet<string>,
): boolean {
  if (!once) return false;
  const workers = state.slots.filter((slot) => slot.role === 'worker');
  return (
    workers.length > 0 &&
    workers.every((slot) => slot.run === null && (slot.runsDone >= 1 || idleSeen.has(slot.slot)))
  );
}

function capSignal(
  flag: NonNullable<StopSignal['cap']>['flag'],
  current: number,
  configured: number,
): StopSignal {
  const why = `--${flag} reached · ${String(current)} / ${String(configured)}`;
  return { kind: 'drain', by: 'cap', reason: 'cap', why, cap: { flag, current, configured } };
}

function breakerSignal(why: string): StopSignal {
  return { kind: 'drain', by: 'breaker', reason: 'breaker', why };
}

const PREPARING: readonly SlotPhase[] = Object.freeze(['claimed', 'ordered', 'launched']);

function itemCap(state: DirectorState): StopSignal | undefined {
  const { caps, counters } = state;
  if (state.slots.some((slot) => slot.role === 'worker' && PREPARING.includes(slot.phase))) {
    return undefined;
  }
  if (caps.maxItems !== null && counters.runs >= caps.maxItems) {
    return capSignal('max-items', counters.runs, caps.maxItems);
  }
  const workers = state.slots.filter((slot) => slot.role === 'worker');
  const per = caps.maxItemsPerSlot;
  if (per !== null && workers.length > 0 && workers.every((slot) => slot.runsDone >= per)) {
    return capSignal('max-items-per-slot', Math.min(...workers.map((w) => w.runsDone)), per);
  }
  return undefined;
}

export function capsReached(input: {
  readonly state: DirectorState;
  readonly now: number;
  readonly fatal: string | undefined;
}): StopSignal | undefined {
  const { state, now, fatal } = input;
  const minutes = state.caps.maxMinutes;
  if (minutes !== null && now - Date.parse(state.startedAt) >= minutes * MINUTE_MS) {
    return capSignal(
      'max-minutes',
      Math.floor((now - Date.parse(state.startedAt)) / MINUTE_MS),
      minutes,
    );
  }
  const failed = state.counters.failedAt.filter((at) => now - Date.parse(at) <= FAILED_WINDOW_MS);
  if (failed.length >= FAILED_LIMIT) {
    return breakerSignal(`${String(failed.length)} failed runs in 30 minutes`);
  }
  if (fatal !== undefined && FATAL_CLASSES.includes(fatal)) return breakerSignal(fatal);
  const faults = state.counters.gateFaultsInRow ?? 0;
  if (faults >= GATE_FAULT_LIMIT) {
    return breakerSignal(`${String(faults)} runs in a row ended as gate-tool-fault`);
  }
  return itemCap(state);
}

export function teamStopLine(
  comments: readonly { readonly body: string; readonly trusted: boolean }[],
  prefix: string,
): string | undefined {
  return stopOrderOf(comments, prefix);
}

export function mayLiftHold(input: {
  readonly hold: Hold | null;
  readonly teamStop: string | undefined;
}): boolean {
  const { hold, teamStop } = input;
  return hold?.by !== 'sweep-log' || teamStop === undefined;
}

export function liftHold(state: DirectorState): DirectorState {
  return state.hold === null ? state : { ...state, hold: null };
}

export function holdFor(by: HoldBy, now: number): Hold {
  return { at: isoOf(now), by };
}

export function slotTripped(slot: SlotRecord): boolean {
  return slot.role === 'worker' && slot.failedInRow >= SLOT_FAILED_LIMIT;
}

export function exitCodeOf(reason: EndReason): 0 | 4 | 75 {
  if (reason === 'self-update') return 75;
  return reason === 'breaker' || reason === 'error' || reason === 'crash' ? 4 : 0;
}

export function stoppingLine(running: number, why: string): string {
  return `contribute: stopping (${why}). ${String(running)} runs still work. Press Ctrl+C again to stop them now.`;
}

export function drainingLine(why: string): string {
  return `contribute: the runner already drains (${why}). Press Ctrl+C again to stop the runs now.`;
}

export function minutesOf(run: RunRecord, now: number): number {
  const started = startedAtOf(run.runId);
  return started === undefined ? 0 : Math.max(0, Math.floor((now - started) / MINUTE_MS));
}

export function holdsWork(slot: SlotRecord): boolean {
  return slot.role === 'worker' ? slot.run !== null : slot.phase !== 'free';
}

function workingOf(slot: SlotRecord, now: number): readonly string[] {
  if (!holdsWork(slot)) return [];
  if (slot.role !== 'worker') {
    const minutes = slot.run === null ? 0 : minutesOf(slot.run, now);
    return [`${slot.slot} ${slot.role} ${String(minutes)} min`];
  }
  return slot.run === null
    ? []
    : [`${slot.slot} #${String(slot.run.issue)} ${String(minutesOf(slot.run, now))} min`];
}

export function drainStatusLine(state: DirectorState, now: number): string {
  const working = state.slots.flatMap((slot) => workingOf(slot, now));
  return `contribute: still working: ${working.join(', ')}`;
}

export function endLineInputOf(
  reason: EndReason,
  ledger: readonly RunSummary[],
  live: readonly LiveClaim[],
  usageUnknown: number,
): EndLineInput {
  const outcomes = new Map<string, number>();
  for (const run of ledger) outcomes.set(run.outcome, (outcomes.get(run.outcome) ?? 0) + 1);
  return { reason, outcomes, liveClaims: live.map((claim) => claim.issue), usageUnknown };
}

export function runTable(ledger: readonly RunSummary[]): readonly string[] {
  return ledger.map((run) => {
    const tokens = run.tokens === undefined ? 'unknown' : String(run.tokens);
    return `${run.slot}  #${String(run.issue)}  ${run.state}  ${run.outcome}  ${String(run.minutes)} min  ${tokens} tokens`;
  });
}

export function liveClaimLine(claim: LiveClaim): string {
  return `contribute: the claim of #${String(claim.issue)} stays live until ${claim.leaseUntil}. It then expires, and any worker takes it over.`;
}
