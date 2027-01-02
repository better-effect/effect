import type {
  Cooldown,
  Counters,
  DirectorState,
  Outcome,
  ReleaseReason,
  RunEndClass,
  SlotRecord,
} from '@better-effect/zf-model';
import { causeNoted, causesCleared, traceClassOf } from '@better-effect/zf-model';
import { slotOf } from '@better-effect/zf-state';
import {
  CAP_DRAIN_CAUSE,
  boundedEvidence,
  directorFailuresAfter,
  failureExpired,
  isDirectorSideCause,
  isVendorScopedCause,
  isGateFaultCause,
  isInfraCause,
  isoOf,
  runEndClassOf,
} from '@better-effect/zf-model';

export const RELEASE_OF: Readonly<Record<Outcome, 'by-result' | 'none'>> = Object.freeze({
  completed: 'by-result',
  'handed-off': 'by-result',
  blocked: 'by-result',
  failed: 'by-result',
  stopped: 'by-result',
  paused: 'none',
  'ownership-lost': 'none',
  'needs-input': 'none',
});
export type WorktreeMode = 'remove' | 'remove-when-clean' | 'remove-unless-work' | 'keep';
export const WORKTREE_OF: Readonly<Record<Outcome, WorktreeMode>> = Object.freeze({
  completed: 'remove',
  'handed-off': 'remove',
  blocked: 'remove-when-clean',
  paused: 'keep',
  failed: 'remove-unless-work',
  stopped: 'remove-unless-work',
  'ownership-lost': 'remove-when-clean',
  'needs-input': 'keep',
});
export const RELEASE_REASON_OF: Readonly<Record<Outcome, ReleaseReason | undefined>> =
  Object.freeze({
    completed: 'done',
    'handed-off': 'handoff',
    blocked: 'blocked',
    failed: 'stopped',
    stopped: 'stopped',
    paused: undefined,
    'ownership-lost': undefined,
    'needs-input': undefined,
  });

const STAYED: readonly Outcome[] = Object.freeze(['completed', 'handed-off', 'blocked']);

export interface AfterEnd {
  readonly outcome: Outcome;
  readonly released: ReleaseReason | undefined;
  readonly made: boolean;
  readonly cause: string | undefined;
  readonly kept: boolean;
  readonly moved: boolean;
  readonly stage: string;
}

type Counted = Pick<Cooldown, 'failures' | 'failedAt' | 'stage' | 'director'>;

interface Times {
  readonly now: number;
  readonly cooldownMs: number;
  readonly failureWindowMs: number;
}

export interface EndWindows {
  readonly runnerWindowMs: number;
  readonly environmentWindowMs: number;
  readonly environmentByCause?: boolean;
}

const ENVIRONMENT_COOLDOWN_BASE_MS = 300_000;
const ENVIRONMENT_COOLDOWN_MAX_MS = 14_400_000;
const WAITING_COOLDOWN_MS = 300_000;
const ENVIRONMENT_ENDS_MAX = 500;
const DOUBLINGS_MAX = 16;

function endClassOf(end: AfterEnd): RunEndClass {
  return runEndClassOf(end.outcome, end.cause);
}

function counted(parts: {
  readonly failures: number;
  readonly failedAt: string | undefined;
  readonly stage: string | undefined;
  readonly director: Cooldown['director'];
}): Counted {
  const { failures, failedAt, stage, director } = parts;
  return {
    failures,
    ...(failedAt === undefined ? {} : { failedAt }),
    ...(stage === undefined ? {} : { stage }),
    ...(director === undefined ? {} : { director }),
  };
}

function isCapCut(end: AfterEnd): boolean {
  return end.outcome === 'stopped' && end.cause === CAP_DRAIN_CAUSE;
}

function countsAsModelFailure(end: AfterEnd): boolean {
  return isCapCut(end) || endClassOf(end) === 'model';
}

function staleCount(old: Cooldown | undefined, end: AfterEnd, times: Times): boolean {
  if (old === undefined) return false;
  const window = { now: times.now, ms: times.failureWindowMs };
  return failureExpired(old, window) || (old.stage !== undefined && old.stage !== end.stage);
}

function directorAfter(
  director: Cooldown['director'],
  end: AfterEnd,
  times: Times,
): Cooldown['director'] {
  if (endClassOf(end) !== 'environment') return undefined;
  const moment = { now: times.now, ms: times.failureWindowMs, stage: end.stage };
  return directorFailuresAfter(director, end.cause ?? end.outcome, moment);
}

function failuresOf(old: Cooldown | undefined, end: AfterEnd, times: Times): Counted {
  const kept = staleCount(old, end, times) ? undefined : old;
  const failures = kept?.failures ?? 0;
  if (countsAsModelFailure(end)) {
    const director = old?.director;
    const stamp = { failedAt: isoOf(times.now), stage: end.stage };
    return counted({ failures: failures + 1, ...stamp, director });
  }
  const at = { failedAt: kept?.failedAt, stage: kept?.stage };
  return counted({ failures, ...at, director: directorAfter(old?.director, end, times) });
}

function resetCount(
  cooldowns: DirectorState['cooldowns'],
  issue: number,
): DirectorState['cooldowns'] {
  return cooldowns.map((cooldown) =>
    cooldown.issue === issue
      ? {
          issue: cooldown.issue,
          until: cooldown.until,
          why: cooldown.why,
          ...counted({
            failures: 0,
            failedAt: undefined,
            stage: undefined,
            director: undefined,
          }),
        }
      : cooldown,
  );
}

function movesLabel(end: AfterEnd): boolean {
  const environment = endClassOf(end) === 'environment';
  return end.moved && end.outcome !== 'failed' && !environment && !isDirectorSideCause(end.cause);
}

function setsCooldown(end: AfterEnd): boolean {
  const unmoved = !end.moved && STAYED.includes(end.outcome);
  const environment = endClassOf(end) === 'environment';
  return (
    end.outcome === 'failed' || end.made || unmoved || end.released === 'stopped' || environment
  );
}

export function environmentCooldownMs(count: number): number {
  const doublings = Math.min(Math.max(count - 1, 0), DOUBLINGS_MAX);
  return Math.min(ENVIRONMENT_COOLDOWN_BASE_MS * 2 ** doublings, ENVIRONMENT_COOLDOWN_MAX_MS);
}

function isWaitingEnd(end: AfterEnd): boolean {
  return end.outcome === 'handed-off' && end.released === 'waiting' && !end.moved;
}

function cooldownLengthOf(end: AfterEnd, tally: Counted, times: Times): number {
  if (endClassOf(end) === 'environment') return environmentCooldownMs(tally.director?.count ?? 1);
  return isWaitingEnd(end) ? Math.min(times.cooldownMs, WAITING_COOLDOWN_MS) : times.cooldownMs;
}

function cooldownsOf(
  state: DirectorState,
  issue: number,
  end: AfterEnd,
  times: Times,
): DirectorState['cooldowns'] {
  const asked = end.outcome === 'stopped' && endClassOf(end) !== 'environment';
  if (asked && !isCapCut(end)) return state.cooldowns;
  const kept = movesLabel(end) ? resetCount(state.cooldowns, issue) : state.cooldowns;
  if (!setsCooldown(end)) return kept;
  const old = kept.find((cooldown) => cooldown.issue === issue);
  const counts = failuresOf(old, end, times);
  const next: Cooldown = {
    issue,
    until: isoOf(times.now + cooldownLengthOf(end, counts, times)),
    why: end.cause ?? end.outcome,
    ...counts,
  };
  return [...kept.filter((cooldown) => cooldown.issue !== issue), next];
}

function slotFailureOf(end: AfterEnd, before: number): number {
  const kind = endClassOf(end);
  if (kind === 'model') return before + 1;
  return kind === 'none' ? 0 : before;
}

export function withinWindow(at: string, now: number, windowMs: number): boolean {
  const stamp = Date.parse(at);
  return !Number.isNaN(stamp) && now - Math.min(stamp, now) < windowMs;
}

function failedAtAfter(counters: Counters, kind: RunEndClass, now: number, ms: number) {
  const added = kind === 'model' ? [...counters.failedAt, isoOf(now)] : counters.failedAt;
  return added.filter((at) => withinWindow(at, now, ms));
}

function causesAfter(item: SlotRecord, end: AfterEnd): SlotRecord {
  const kind = endClassOf(end);
  if (kind === 'model') return causeNoted(item, traceClassOf('failed', end.cause));
  return kind === 'none' ? causesCleared(item) : item;
}

function environmentEndsAfter(
  counters: Counters,
  end: AfterEnd,
  now: number,
  ms: number,
  item: { readonly issue: number; readonly always: boolean },
): Counters['environmentEnds'] {
  const { issue } = item;
  const once = isInfraCause(end.cause);
  const kept = (counters.environmentEnds ?? []).filter((each) => !once || each.issue !== issue);
  const isEnvironment = endClassOf(end) === 'environment' && !isVendorScopedCause(end.cause);
  if (!isEnvironment && counters.environmentEnds === undefined) return undefined;
  const entry = {
    at: isoOf(now),
    cause: boundedEvidence(end.cause ?? 'unrecognized'),
    ...(once || item.always ? { issue } : {}),
  };
  const added = isEnvironment ? [...kept, entry] : kept;
  return added.filter((each) => withinWindow(each.at, now, ms)).slice(-ENVIRONMENT_ENDS_MAX);
}

function gateFaultsAfter(counters: Counters, end: AfterEnd, issue: number): Counters {
  if (isGateFaultCause(end.cause)) {
    if (counters.gateFaultIssue === issue) return counters;
    return {
      ...counters,
      gateFaultsInRow: (counters.gateFaultsInRow ?? 0) + 1,
      gateFaultIssue: issue,
    };
  }
  if (endClassOf(end) !== 'none') return counters;
  const { gateFaultIssue: dropped, ...rest } = counters;
  if (dropped === undefined && counters.gateFaultsInRow === undefined) return counters;
  return counters.gateFaultsInRow === undefined ? rest : { ...rest, gateFaultsInRow: 0 };
}

function countersAfter(
  counters: Counters,
  end: AfterEnd,
  now: number,
  windows: EndWindows,
  issue: number,
): Counters {
  const { environmentByCause = false } = windows;
  const good = environmentByCause && endClassOf(end) === 'none';
  const environmentEnds = environmentEndsAfter(
    good && counters.environmentEnds !== undefined
      ? { ...counters, environmentEnds: [] }
      : counters,
    end,
    now,
    windows.environmentWindowMs,
    { issue, always: environmentByCause },
  );
  const failedAt = failedAtAfter(counters, endClassOf(end), now, windows.runnerWindowMs);
  const base = {
    ...counters,
    failedAt,
    ...(environmentEnds === undefined ? {} : { environmentEnds }),
  };
  return gateFaultsAfter(base, end, issue);
}

const WAKING: readonly string[] = Object.freeze(['completed', 'handed-off']);

function wakesOthers(end: AfterEnd): boolean {
  return end.moved && WAKING.includes(end.outcome);
}

function woken(item: SlotRecord, now: number, wake: boolean): SlotRecord {
  if (!wake) return item;
  const idle = item.role === 'worker' && item.phase === 'free' && item.run === null;
  const later = item.nextPickAt === null || Date.parse(item.nextPickAt) > now;
  return idle && later ? { ...item, nextPickAt: isoOf(now) } : item;
}

export function afterRun(
  state: DirectorState,
  slot: string,
  end: AfterEnd,
  now: number,
  cooldownMs: number,
  breakerMs: number,
  failureWindowMs: number,
  windows: EndWindows,
): DirectorState {
  const record = slotOf(state, slot);
  const issue = record?.run?.issue;
  if (record === undefined || issue === undefined) return state;
  return {
    ...state,
    counters: countersAfter(state.counters, end, now, windows, issue),
    cooldowns: cooldownsOf(state, issue, end, { now, cooldownMs, failureWindowMs }),
    slots: state.slots.map((item) =>
      item.slot === slot
        ? {
            ...causesAfter(item, end),
            run: null,
            phase: 'free',
            failedInRow: slotFailureOf(end, item.failedInRow),
            nextPickAt: end.kept ? isoOf(now + breakerMs) : item.nextPickAt,
          }
        : woken(item, now, wakesOthers(end)),
    ),
  };
}
