import type {
  Cooldown,
  Counters,
  DirectorState,
  Outcome,
  ReleaseReason,
} from '@better-effect/zf-model';
import {
  CAP_DRAIN_CAUSE,
  STOP_CAUSE,
  directorFailuresAfter,
  failureExpired,
  isDirectorSideCause,
  isGateFaultCause,
  isTransientCause,
  isoOf,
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
  if (isCapCut(end)) return true;
  if (end.outcome !== 'failed') return false;
  return end.cause === undefined || !isDirectorSideCause(end.cause);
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
  if (end.outcome !== 'failed') return undefined;
  const { cause } = end;
  if (cause === undefined || isTransientCause(cause)) return director;
  const moment = { now: times.now, ms: times.failureWindowMs, stage: end.stage };
  return directorFailuresAfter(director, cause, moment);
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
  return end.moved && end.outcome !== 'failed' && !isDirectorSideCause(end.cause);
}

function setsCooldown(end: AfterEnd): boolean {
  const unmoved = !end.moved && STAYED.includes(end.outcome);
  return end.outcome === 'failed' || end.made || unmoved || end.released === 'stopped';
}

function cooldownsOf(
  state: DirectorState,
  issue: number,
  end: AfterEnd,
  times: Times,
): DirectorState['cooldowns'] {
  if (end.outcome === 'stopped' && !isCapCut(end)) return state.cooldowns;
  const kept = movesLabel(end) ? resetCount(state.cooldowns, issue) : state.cooldowns;
  if (!setsCooldown(end)) return kept;
  const old = kept.find((cooldown) => cooldown.issue === issue);
  const next: Cooldown = {
    issue,
    until: isoOf(times.now + times.cooldownMs),
    why: end.cause ?? end.outcome,
    ...failuresOf(old, end, times),
  };
  return [...kept.filter((cooldown) => cooldown.issue !== issue), next];
}

function slotFailureOf(end: AfterEnd, before: number): number {
  if (end.outcome === 'stopped') return before;
  if (end.outcome !== 'failed') return 0;
  return end.cause === STOP_CAUSE || isTransientCause(end.cause) ? before : before + 1;
}

function countersAfter(counters: Counters, end: AfterEnd, now: number): Counters {
  const failed =
    end.outcome === 'failed'
      ? { ...counters, failedAt: [...counters.failedAt, isoOf(now)] }
      : counters;
  if (isGateFaultCause(end.cause)) {
    return { ...failed, gateFaultsInRow: (counters.gateFaultsInRow ?? 0) + 1 };
  }
  return counters.gateFaultsInRow === undefined ? failed : { ...failed, gateFaultsInRow: 0 };
}

export function afterRun(
  state: DirectorState,
  slot: string,
  end: AfterEnd,
  now: number,
  cooldownMs: number,
  breakerMs: number,
  failureWindowMs: number,
): DirectorState {
  const record = state.slots.find((item) => item.slot === slot);
  const issue = record?.run?.issue;
  if (record === undefined || issue === undefined) return state;
  return {
    ...state,
    counters: countersAfter(state.counters, end, now),
    cooldowns: cooldownsOf(state, issue, end, { now, cooldownMs, failureWindowMs }),
    slots: state.slots.map((item) =>
      item.slot === slot
        ? {
            ...item,
            run: null,
            phase: 'free',
            failedInRow: slotFailureOf(end, item.failedInRow),
            nextPickAt: end.kept ? isoOf(now + breakerMs) : item.nextPickAt,
          }
        : item,
    ),
  };
}
