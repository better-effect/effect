import { NO_STOP } from './loop-context.ts';
import { keepsOnlyRef } from '@better-effect/zf-claims';
import { stopOrderOf } from '@better-effect/zf-process-rules';
import { NO_LIMIT, isoOf, RUNNER_FAULT_CLASS, startedAtOf } from '@better-effect/zf-model';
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
export const RETIRE_BUDGET_MS = 45_000;
export const SLOT_FAILED_LIMIT = 3;
export const FATAL_CLASSES: readonly string[] = Object.freeze([
  'credentials-lost',
  'permission-denied',
  RUNNER_FAULT_CLASS,
]);
export { STOP_CAUSE } from '@better-effect/zf-model';

export const RANK: Readonly<Record<StopKind, number>> = Object.freeze({
  none: 0,
  drain: 1,
  resume: 2,
  now: 3,
});
const MINUTE_MS = 60_000;

export { NO_STOP };

function fileSignal(stopFile: string | undefined): StopSignal | undefined {
  if (stopFile === undefined) return undefined;
  const words = stopFile.trim().split(/\s+/u);
  const flagged = words[1] === 'flag';
  const kind = words[0] === 'now' || words[0] === 'resume' ? words[0] : 'drain';
  return {
    kind,
    by: flagged ? 'stop-flag' : 'stop-file',
    reason: kind,
    why: flagged ? 'pnpm contribute --stop' : 'the stop file',
  };
}

function signalOf(counted: number): StopSignal | undefined {
  if (counted === 0) return undefined;
  const kind = counted >= 2 ? 'resume' : 'drain';
  return {
    kind,
    by: 'sigint',
    reason: kind,
    why: kind === 'resume' ? 'a second signal' : 'a signal',
  };
}

export function stopKind(input: StopKindInput): StopSignal {
  const found: (StopSignal | undefined)[] = [
    input.previous,
    signalOf(input.signals.sigint + input.signals.sigterm),
    fileSignal(input.stopFile),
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
    workers.every(
      (slot) =>
        keepsOnlyRef(slot.run) ||
        (slot.run === null && (slot.runsDone >= 1 || idleSeen.has(slot.slot))),
    )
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
}): StopSignal | undefined {
  const { state, now } = input;
  const minutes = state.caps.maxMinutes;
  if (minutes !== null && now - Date.parse(state.startedAt) >= minutes * MINUTE_MS) {
    return capSignal(
      'max-minutes',
      Math.floor((now - Date.parse(state.startedAt)) / MINUTE_MS),
      minutes,
    );
  }
  return itemCap(state);
}

export function markerHeadsOf(texts: ReadonlyMap<string, string>): readonly string[] {
  const heads = new Set<string>();
  for (const [key, text] of texts) {
    heads.add(key.toUpperCase());
    const found = /`([A-Z][A-Z0-9-]+)\b/u.exec(text)?.[1];
    if (found !== undefined) heads.add(found);
  }
  return [...heads];
}

function unfenced(body: string): string {
  let inside = false;
  const lines: string[] = [];
  for (const line of body.split(/\r?\n/u)) {
    if (line.trimStart().startsWith('```')) {
      inside = !inside;
      lines.push('');
    } else {
      lines.push(inside ? '' : line);
    }
  }
  return lines.join('\n');
}

function isMarkerBody(body: string, heads: readonly string[]): boolean {
  return body
    .split(/\r?\n/u)
    .some((line) => heads.some((head) => line === head || line.startsWith(`${head} `)));
}

export function teamStopLine(
  comments: readonly { readonly body: string; readonly trusted: boolean }[],
  prefix: string,
  heads: readonly string[] = [],
): string | undefined {
  const plain = comments
    .filter((comment) => !isMarkerBody(comment.body, heads))
    .map((comment) => ({ ...comment, body: unfenced(comment.body) }));
  return stopOrderOf(plain, prefix);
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

export function slotTripped(slot: SlotRecord, limit: number): boolean {
  const repeated = limit === NO_LIMIT && typeof slot.repeatedCause === 'string';
  return slot.role === 'worker' && (repeated || slot.failedInRow >= limit);
}

export function exitCodeOf(reason: EndReason): 0 | 4 | 75 {
  if (reason === 'self-update') return 75;
  return reason === 'breaker' || reason === 'error' || reason === 'crash' ? 4 : 0;
}

export function stoppingLine(running: number, why: string): string {
  return `contribute: stopping (${why}). ${String(running)} runs still work. Press Ctrl+C again to leave them to the next start, or run pnpm contribute --stop now to end them.`;
}

export function drainingLine(why: string): string {
  return `contribute: the runner already drains (${why}). Press Ctrl+C again to leave the runs to the next start.`;
}

export function minutesOf(run: RunRecord, now: number): number {
  const started = startedAtOf(run.runId);
  return started === undefined ? 0 : Math.max(0, Math.floor((now - started) / MINUTE_MS));
}

export function holdsWork(slot: SlotRecord): boolean {
  return slot.role === 'worker'
    ? slot.run !== null && !keepsOnlyRef(slot.run)
    : slot.phase !== 'free';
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
  counts?: ReadonlyMap<string, number>,
): EndLineInput {
  const made = new Map<string, number>();
  for (const run of ledger) made.set(run.outcome, (made.get(run.outcome) ?? 0) + 1);
  const outcomes = counts ?? made;
  return { reason, outcomes, liveClaims: live.map((claim) => claim.issue), usageUnknown };
}

export const RUN_TABLE_LINES = 50;

export function runTable(ledger: readonly RunSummary[]): readonly string[] {
  return ledger.slice(-RUN_TABLE_LINES).map((run) => {
    const tokens = run.tokens === undefined ? 'unknown' : String(run.tokens);
    return `${run.slot}  #${String(run.issue)}  ${run.state}  ${run.outcome}  ${String(run.minutes)} min  ${tokens} tokens`;
  });
}

export function liveClaimLine(claim: LiveClaim): string {
  return `contribute: the claim of #${String(claim.issue)} stays live until ${claim.leaseUntil}. It then expires, and any worker takes it over.`;
}
