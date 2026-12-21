import type { DirectorState, Outcome, ReleaseReason } from '@better-effect/zf-model';
import { isoOf } from '@better-effect/zf-model';

export const RELEASE_OF: Readonly<Record<Outcome, 'by-result' | 'none'>> = Object.freeze({
  completed: 'by-result',
  'handed-off': 'by-result',
  blocked: 'by-result',
  failed: 'by-result',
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
  'ownership-lost': 'remove-when-clean',
  'needs-input': 'keep',
});
export const RELEASE_REASON_OF: Readonly<Record<Outcome, ReleaseReason | undefined>> =
  Object.freeze({
    completed: 'done',
    'handed-off': 'handoff',
    blocked: 'blocked',
    failed: 'stopped',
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

function cooldownsOf(
  state: DirectorState,
  issue: number,
  end: AfterEnd,
  now: number,
  cooldownMs: number,
): DirectorState['cooldowns'] {
  const failed = end.outcome === 'failed';
  const unmoved = !end.moved && STAYED.includes(end.outcome);
  if (!failed && !end.made && !unmoved && end.released !== 'stopped') return state.cooldowns;
  const old = state.cooldowns.find((cooldown) => cooldown.issue === issue);
  const next = {
    issue,
    until: isoOf(now + cooldownMs),
    why: end.cause ?? end.outcome,
    failures: (old?.failures ?? 0) + (failed ? 1 : 0),
  };
  return [...state.cooldowns.filter((cooldown) => cooldown.issue !== issue), next];
}

const NOT_THE_SLOT: readonly string[] = Object.freeze(['stopped-by-a-person']);

function slotFailureOf(failed: boolean, cause: string | undefined, before: number): number {
  if (!failed) return 0;
  return cause !== undefined && NOT_THE_SLOT.includes(cause) ? before : before + 1;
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
    cooldowns: cooldownsOf(state, issue, end, now, cooldownMs),
    slots: state.slots.map((item) =>
      item.slot === slot
        ? {
            ...item,
            run: null,
            phase: 'free',
            failedInRow: slotFailureOf(failed, end.cause, item.failedInRow),
            nextPickAt: end.kept ? isoOf(now + breakerMs) : item.nextPickAt,
          }
        : item,
    ),
  };
}
