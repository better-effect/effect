import type {
  BudgetLevel,
  GhTally,
  Log,
  TrackerBudget,
  WriteLaneReport,
} from '@better-effect/zf-ports';

export const GH_CALLS_EVENT = 'gh-calls';
export const GH_BUDGET_LOW_EVENT = 'gh-budget-low';
export const GH_BUDGET_OK_EVENT = 'gh-budget-ok';
export const GH_WRITE_LANE_EVENT = 'gh-write-lane';

export const GH_CALLS_EVERY_MS = 60_000;
const WINDOW_MS = 1_800_000;

export interface GhNoteMemory {
  seen: number;
  notedAt: number | undefined;
  lowFor: number | undefined;
  step: number;
  open: boolean;
}

export interface GhNoteInput {
  readonly log: Log;
  readonly tick: number;
  readonly now?: number;
  readonly last?: boolean;
  readonly total: number | undefined;
  readonly tally: (() => GhTally) | undefined;
  readonly budget: TrackerBudget | undefined;
  readonly lane?: WriteLaneReport | undefined;
}

export function newGhNote(): GhNoteMemory {
  return { seen: 0, notedAt: undefined, lowFor: undefined, step: 0, open: false };
}

const WAITING: readonly string[] = Object.freeze([
  'low-value reads',
  'new claims',
  'every read that guards no write',
]);
const STEPS: Readonly<Record<BudgetLevel, number>> = Object.freeze({
  ok: 0,
  slow: 1,
  'no-claims': 2,
  'first-only': 3,
});

export function claimsWait(budget: TrackerBudget | undefined): boolean {
  return STEPS[budget?.level ?? 'ok'] >= STEPS['no-claims'] || (budget?.writesShutMs ?? 0) > 0;
}

function levelFields(budget: TrackerBudget): Readonly<Record<string, string | readonly string[]>> {
  const { level } = budget;
  return level === undefined ? {} : { level, waiting: WAITING.slice(0, STEPS[level]) };
}

function budgetFields(budget: TrackerBudget | undefined): Readonly<Record<string, number>> {
  if (budget === undefined) return {};
  const { remaining, limit, resetAt, graphqlRemaining, graphqlResetAt, writesShutMs } = budget;
  return {
    remaining,
    limit,
    resetAt,
    ...(graphqlRemaining === undefined ? {} : { graphqlRemaining }),
    ...(graphqlResetAt === undefined ? {} : { graphqlResetAt }),
    ...(writesShutMs === undefined ? {} : { writesShutMs }),
  };
}

function tallyFields(tally: GhTally | undefined): Readonly<Record<string, unknown>> {
  if (tally === undefined) return {};
  const { kinds, notModified, notModifiedKinds, userKinds } = tally;
  return {
    kinds,
    notModified,
    ...(notModifiedKinds === undefined ? {} : { notModifiedKinds }),
    ...(userKinds === undefined ? {} : { userKinds }),
  };
}

function tooSoon(input: GhNoteInput, memory: GhNoteMemory): boolean {
  const { now, last } = input;
  if (now === undefined || memory.notedAt === undefined || last === true) return false;
  return now - memory.notedAt < GH_CALLS_EVERY_MS;
}

function noteCalls(input: GhNoteInput, memory: GhNoteMemory): void {
  const { total } = input;
  if (total === undefined || total === memory.seen || tooSoon(input, memory)) return;
  input.log.event({
    event: GH_CALLS_EVENT,
    detail: {
      tick: input.tick,
      calls: total - memory.seen,
      total,
      ...tallyFields(input.tally?.()),
      ...budgetFields(input.budget),
    },
  });
  memory.seen = total;
  memory.notedAt = input.now;
}

function noteBudget(input: GhNoteInput, memory: GhNoteMemory): void {
  const { budget } = input;
  if (budget === undefined) return;
  const step = STEPS[budget.level ?? (budget.low ? 'slow' : 'ok')];
  const past = budget.resetAt - (memory.lowFor ?? -Infinity) >= WINDOW_MS;
  if (step > 0 && (past || step > memory.step)) {
    const detail = { ...budgetFields(budget), ...levelFields(budget) };
    input.log.event({ event: GH_BUDGET_LOW_EVENT, detail });
    memory.lowFor = budget.resetAt;
    memory.step = step;
    memory.open = true;
    return;
  }
  if (step === 0 && memory.open) {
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
