import type { Cooldown, DirectorState, Outcome, ReleaseReason } from '@better-effect/zf-model';
import {
  STOP_CAUSE,
  directorFailuresAfter,
  isDirectorSideCause,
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
}

type Counted = Pick<Cooldown, 'failures' | 'failedAt' | 'director'>;

function failuresOf(old: Cooldown | undefined, end: AfterEnd, now: number): Counted {
  const failures = old?.failures ?? 0;
  const director = old?.director;
  const failedAt = old?.failedAt;
  if (end.outcome !== 'failed') return counted(failures, failedAt, director);
  if (end.cause === undefined || !isDirectorSideCause(end.cause)) {
    return counted(failures + 1, isoOf(now), director);
  }
  return counted(failures, failedAt, directorFailuresAfter(director, end.cause));
}

function counted(
  failures: number,
  failedAt: string | undefined,
  director: Cooldown['director'],
): Counted {
  return {
    failures,
    ...(failedAt === undefined ? {} : { failedAt }),
    ...(director === undefined ? {} : { director }),
  };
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
          ...counted(0, undefined, cooldown.director),
        }
      : cooldown,
  );
}

function cooldownsOf(
  state: DirectorState,
  issue: number,
  end: AfterEnd,
  time: { readonly now: number; readonly cooldownMs: number },
): DirectorState['cooldowns'] {
  if (end.outcome === 'stopped') return state.cooldowns;
  const reset = end.moved && !isDirectorSideCause(end.cause);
  const kept = reset ? resetCount(state.cooldowns, issue) : state.cooldowns;
  const failed = end.outcome === 'failed';
  const unmoved = !end.moved && STAYED.includes(end.outcome);
  if (!failed && !end.made && !unmoved && end.released !== 'stopped') return kept;
  const old = kept.find((cooldown) => cooldown.issue === issue);
  const next: Cooldown = {
    issue,
    until: isoOf(time.now + time.cooldownMs),
    why: end.cause ?? end.outcome,
    ...failuresOf(old, end, time.now),
  };
  return [...kept.filter((cooldown) => cooldown.issue !== issue), next];
}

function slotFailureOf(end: AfterEnd, before: number): number {
  if (end.outcome === 'stopped') return before;
  if (end.outcome !== 'failed') return 0;
  return end.cause === STOP_CAUSE ? before : before + 1;
}

export function afterRun(
  state: DirectorState,
  slot: string,
  end: AfterEnd,
  now: number,
  cooldownMs: number,
  breakerMs: number,
): DirectorState {
  const record = state.slots.find((item) => item.slot === slot);
  const issue = record?.run?.issue;
  if (record === undefined || issue === undefined) return state;
  const failed = end.outcome === 'failed';
  return {
    ...state,
    counters: failed
      ? { ...state.counters, failedAt: [...state.counters.failedAt, isoOf(now)] }
      : state.counters,
    cooldowns: cooldownsOf(state, issue, end, { now, cooldownMs }),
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
