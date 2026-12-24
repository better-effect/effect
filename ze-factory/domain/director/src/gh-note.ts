import type { GhTally, Log, TrackerBudget, WriteLaneReport } from '@better-effect/zf-ports';

export const GH_CALLS_EVENT = 'gh-calls';
export const GH_BUDGET_LOW_EVENT = 'gh-budget-low';
export const GH_BUDGET_OK_EVENT = 'gh-budget-ok';
export const GH_WRITE_LANE_EVENT = 'gh-write-lane';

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
  readonly lane?: WriteLaneReport | undefined;
}

export function newGhNote(): GhNoteMemory {
  return { seen: 0, lowFor: undefined, open: false };
}

function budgetFields(budget: TrackerBudget | undefined): Readonly<Record<string, number>> {
  if (budget === undefined) return {};
  const { remaining, limit, resetAt, graphqlRemaining } = budget;
  const core = { remaining, limit, resetAt };
  return graphqlRemaining === undefined ? core : { ...core, graphqlRemaining };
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
      ...(tally === undefined ? {} : { kinds: tally.kinds, notModified: tally.notModified }),
      ...budgetFields(input.budget),
    },
  });
  memory.seen = total;
}

function noteBudget(input: GhNoteInput, memory: GhNoteMemory): void {
  const { budget } = input;
  if (budget === undefined) return;
  if (budget.low && memory.lowFor !== budget.resetAt) {
    input.log.event({ event: GH_BUDGET_LOW_EVENT, detail: budgetFields(budget) });
    memory.lowFor = budget.resetAt;
    memory.open = true;
    return;
  }
  if (!budget.low && memory.open) {
    input.log.event({ event: GH_BUDGET_OK_EVENT, detail: budgetFields(budget) });
    memory.open = false;
  }
}

function noteLane({ lane, log, tick }: GhNoteInput): void {
  if (lane === undefined || lane.waited + lane.refused === 0) return;
  log.event({ event: GH_WRITE_LANE_EVENT, detail: { tick, ...lane } });
}

export function noteGh(input: GhNoteInput, memory: GhNoteMemory): void {
  noteCalls(input, memory);
  noteLane(input);
  noteBudget(input, memory);
}
