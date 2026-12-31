import {
  INFRA_PREFIX,
  environmentCountOf,
  environmentHoldCauseOf,
  isInfraCause,
} from '@better-effect/zf-model';
import { MAIN_CLEARED_CAUSE } from '@better-effect/zf-work-order';
import { withinWindow } from './finish-state.ts';
import type {
  BreakerConfig,
  Counters,
  DirectorState,
  HoldKey,
  Limits,
  RunnerHoldCause,
} from '@better-effect/zf-model';

export type CounterClear = 'failedAt' | 'environmentEnds' | 'gateFaults';

export interface HoldStart extends HoldKey {
  readonly evidence: string;
  readonly notBefore?: number;
  readonly clears?: CounterClear;
}

const MINUTE_MS = 60_000;
const TOP_CAUSES = 3;

const SLOTS_PER_BASE = 4;

function workersOf(state: DirectorState): number {
  return state.slots.filter((record) => record.role === 'worker').length;
}

export function failedRunsCountOf(limits: Limits, workers: number): number {
  const { runnerCount, slotInRow } = limits.failedRuns;
  return Math.max(slotInRow, Math.ceil((runnerCount * workers) / SLOTS_PER_BASE));
}

export function failedInWindow(state: DirectorState, now: number, limits: Limits): number {
  const { runnerWindowMs } = limits.failedRuns;
  return state.counters.failedAt.filter((at) => withinWindow(at, now, runnerWindowMs)).length;
}

export function failedRunsPassed(state: DirectorState, now: number, limits: Limits): boolean {
  return failedInWindow(state, now, limits) < failedRunsCountOf(limits, workersOf(state));
}

function failedRunsStart(input: {
  readonly state: DirectorState;
  readonly now: number;
  readonly limits: Limits;
}): HoldStart | undefined {
  const { state, now, limits } = input;
  const held = (state.holds ?? []).some(
    (record) => record.scope === 'runner' && record.cause === 'failed-runs',
  );
  if (held || failedRunsPassed(state, now, limits)) return undefined;
  const minutes = Math.round(limits.failedRuns.runnerWindowMs / MINUTE_MS);
  return {
    scope: 'runner',
    cause: 'failed-runs',
    evidence: `${String(failedInWindow(state, now, limits))} model failures in ${String(minutes)} minutes`,
  };
}

function countedBy<A, K extends string>(
  items: readonly A[],
  keyOf: (item: A) => K,
): ReadonlyMap<K, number> {
  const counts = new Map<K, number>();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}

function topOf<K extends string>(
  counts: ReadonlyMap<K, number>,
): readonly (readonly [K, number])[] {
  return [...counts.entries()].toSorted((a, b) => {
    const diff = b[1] - a[1];
    return diff === 0 ? a[0].localeCompare(b[0]) : diff;
  });
}

type EnvironmentEnd = NonNullable<Counters['environmentEnds']>[number];

function sharedCauseOf(cause: string): string {
  const hold = environmentHoldCauseOf(cause);
  if (hold !== 'environment') return hold;
  return isInfraCause(cause) ? INFRA_PREFIX : cause;
}

function sharedByTwoItems(ends: readonly EnvironmentEnd[]): readonly EnvironmentEnd[] {
  const counted = ends.filter((end) => !end.cause.startsWith(MAIN_CLEARED_CAUSE));
  const newest = counted.at(-1);
  if (newest === undefined) return [];
  const same = counted.filter((end) => sharedCauseOf(end.cause) === sharedCauseOf(newest.cause));
  return same.some((end) => end.issue !== newest.issue) ? same : [];
}

function environmentStart(input: {
  readonly counters: Counters;
  readonly now: number;
  readonly breakers: BreakerConfig;
  readonly workers: number;
}): HoldStart | undefined {
  const { windowMinutes } = input.breakers.environmentFailures;
  const count = environmentCountOf(input.breakers.environmentFailures, input.workers);
  const inWindow = (input.counters.environmentEnds ?? []).filter((end) =>
    withinWindow(end.at, input.now, windowMinutes * MINUTE_MS),
  );
  const recent = count === 0 ? sharedByTwoItems(inWindow) : inWindow;
  if (recent.length === 0 || recent.length < count) return undefined;
  const byHold = topOf(countedBy(recent, (end) => environmentHoldCauseOf(end.cause)));
  const byCause = topOf(countedBy(recent, (end) => end.cause));
  const cause: RunnerHoldCause = byHold[0]?.[0] ?? 'environment';
  const named = byCause
    .slice(0, TOP_CAUSES)
    .map(([text, times]) => `${text} x${String(times)}`)
    .join(', ');
  return {
    scope: 'runner',
    cause,
    evidence: `${String(recent.length)} environment ends in ${String(windowMinutes)} minutes: ${named}`,
    clears: 'environmentEnds',
  };
}

function gateToolsStart(counters: Counters, breakers: BreakerConfig): HoldStart | undefined {
  const faults = counters.gateFaultsInRow ?? 0;
  if (faults < breakers.gateFaultsInRow) return undefined;
  return {
    scope: 'runner',
    cause: 'gate-tools',
    evidence: `${String(faults)} runs of different items in a row ended as gate-tool-fault`,
    clears: 'gateFaults',
  };
}

export function breakerHolds(input: {
  readonly state: DirectorState;
  readonly now: number;
  readonly limits: Limits;
  readonly breakers: BreakerConfig;
}): readonly HoldStart[] {
  const { state, now, limits, breakers } = input;
  const found = [
    failedRunsStart({ state, now, limits }),
    environmentStart({ counters: state.counters, now, breakers, workers: workersOf(state) }),
    gateToolsStart(state.counters, breakers),
  ];
  return found.filter((start) => start !== undefined);
}

export function countersCleared(counters: Counters, starts: readonly HoldStart[]): Counters {
  const clears = (what: CounterClear): boolean => starts.some((start) => start.clears === what);
  const { environmentEnds, gateFaultsInRow, ...rest } = counters;
  return {
    ...rest,
    failedAt: clears('failedAt') ? [] : counters.failedAt,
    ...(environmentEnds === undefined
      ? {}
      : { environmentEnds: clears('environmentEnds') ? [] : environmentEnds }),
    ...(gateFaultsInRow === undefined
      ? {}
      : { gateFaultsInRow: clears('gateFaults') ? 0 : gateFaultsInRow }),
  };
}
