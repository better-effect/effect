import type { GhTally, Log, TrackerBudget } from '@better-effect/zf-ports';

export const GH_CALLS_EVENT = 'gh-calls';
export const GH_BUDGET_LOW_EVENT = 'gh-budget-low';
export const GH_BUDGET_OK_EVENT = 'gh-budget-ok';

export interface GhNoteMemory {
  seen: number;
  lowFor: number | undefined;
  open: boolean;
}

export interface GhNoteInput {
  readonly log: Log;
  readonly tick: number;
  readonly total: number | undefined;
  readonly tally: (() => GhTally) | undefined;
  readonly budget: TrackerBudget | undefined;
}

export function newGhNote(): GhNoteMemory {
  return { seen: 0, lowFor: undefined, open: false };
}

function budgetFields(
  budget: TrackerBudget | undefined,
): Readonly<Record<string, number | boolean>> {
  if (budget === undefined) return {};
  const { remaining, limit, resetAt, graphqlRemaining, graphqlLow } = budget;
  return {
    remaining,
    limit,
    resetAt,
    ...(graphqlRemaining === undefined ? {} : { graphqlRemaining }),
    ...(graphqlLow === true ? { graphqlLow } : {}),
  };
}

function tallyFields(tally: GhTally | undefined): Readonly<Record<string, unknown>> {
  if (tally === undefined) return {};
  const { kinds, notModified, purposes, refused } = tally;
  return {
    kinds,
    ...(purposes === undefined ? {} : { purposes }),
    ...(refused === undefined ? {} : { refused }),
    notModified,
  };
}

function lowOf(budget: TrackerBudget): boolean {
  return budget.low || budget.graphqlLow === true;
}

function noteCalls(input: GhNoteInput, memory: GhNoteMemory): void {
  const { total } = input;
  if (total === undefined || total === memory.seen) return;
  const tally = input.tally?.();
  input.log.event({
    event: GH_CALLS_EVENT,
    detail: {
      tick: input.tick,
      calls: total - memory.seen,
      total,
      ...tallyFields(tally),
      ...budgetFields(input.budget),
    },
  });
  memory.seen = total;
}

function noteBudget(input: GhNoteInput, memory: GhNoteMemory): void {
  const { budget } = input;
  if (budget === undefined) return;
  const low = lowOf(budget);
  if (low && memory.lowFor !== budget.resetAt) {
    input.log.event({ event: GH_BUDGET_LOW_EVENT, detail: budgetFields(budget) });
    memory.lowFor = budget.resetAt;
    memory.open = true;
    return;
  }
  if (!low && memory.open) {
    input.log.event({ event: GH_BUDGET_OK_EVENT, detail: budgetFields(budget) });
    memory.open = false;
  }
}

export function noteGh(input: GhNoteInput, memory: GhNoteMemory): void {
  noteCalls(input, memory);
  noteBudget(input, memory);
}
