import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { roundClosed } from '@better-effect/zf-model';
import type {
  OrderInput,
  RoundGate,
  StateError,
  RunRecord,
  RunTiming,
  SlotRecord,
} from '@better-effect/zf-model';
import type { PushPlan } from '@better-effect/zf-effects';
import type { Ending, FinishDeps, FinishResult } from './finish-types.ts';
import { NO_LIMIT } from '@better-effect/zf-model';
import { isKnownMark, noteStuck, roundMarkOf, withMark } from './progress.ts';
import { patchSlot } from '@better-effect/zf-state';
import { RUNNER_FILE_MAX } from '@better-effect/zf-work-order';

export interface Held {
  readonly slot: SlotRecord;
  readonly run: RunRecord;
}

export function timed(run: RunRecord, timing: RunTiming | undefined): RunRecord {
  return timing === undefined ? run : { ...run, timing };
}

export function heldOf(d: FinishDeps, slot: string): Held | undefined {
  const record = d.state.get().slots.find((item) => item.slot === slot);
  return record?.run === null || record?.run === undefined
    ? undefined
    : { slot: record, run: record.run };
}

export function patchRun(
  d: FinishDeps,
  slot: string,
  f: (run: RunRecord) => RunRecord,
): Op<void, StateError> {
  return op<{ errors: StateError }>('patch-run')(async (ctx) => {
    await ctx.use(
      patchSlot(d.state, slot, (record) =>
        record.run === null ? record : { ...record, run: f(record.run) },
      ),
    );
  });
}

export function closeRound(d: FinishDeps, slot: string): Op<void, StateError> {
  return patchRun(d, slot, (run) => timed(run, roundClosed(run.timing, d.clock.now())));
}

export function endingOf(patch: Partial<Ending> & Pick<Ending, 'outcome'>): Ending {
  return {
    releaseReason: undefined,
    cause: undefined,
    routeLine: undefined,
    made: false,
    noWrite: false,
    kept: false,
    moved: false,
    toPlan: false,
    modelCause: false,
    retry: undefined,
    stop: undefined,
    reason: undefined,
    extra: [],
    keepWorktree: false,
    read: [],
    offPath: [],
    summary: undefined,
    ...patch,
  };
}

export type Step =
  | { readonly kind: 'go'; readonly extra?: readonly string[]; readonly push?: PushPlan }
  | { readonly kind: 'ending'; readonly ending: Ending }
  | { readonly kind: 'out'; readonly value: FinishResult };

export type Refusal = Exclude<Step, { readonly kind: 'go' }>;

function refusedEnding(input: {
  readonly cause: string;
  readonly lines: readonly string[];
}): Refusal {
  return {
    kind: 'ending',
    ending: endingOf({
      outcome: 'failed',
      releaseReason: 'stopped',
      cause: input.cause,
      reason: input.lines.join(' '),
      keepWorktree: true,
    }),
  };
}

function budgetOf(
  d: FinishDeps,
  run: RunRecord,
  intake: boolean,
): { readonly limit: number; readonly before: number } {
  return intake
    ? { limit: d.rounds.inputRounds, before: run.intakeRounds ?? 0 }
    : { limit: d.rounds.gateRounds, before: run.gateRounds };
}

export function roundOrFail(
  d: FinishDeps,
  slot: string,
  run: RunRecord,
  input: {
    readonly cause: string;
    readonly lines: readonly string[];
    readonly files: readonly OrderInput[];
    readonly effectsDone?: number;
    readonly gate?: RoundGate;
    readonly facts?: readonly string[];
    readonly budget?: 'intake';
  },
): Op<Refusal, StateError> {
  return op<{ errors: StateError }>('finish-round')(async (ctx) => {
    const intake = input.budget === 'intake';
    const { limit, before } = budgetOf(d, run, intake);
    const mark = limit === NO_LIMIT ? await ctx.use(roundMarkOf(d, run, input)) : undefined;
    const round = before + 1;
    if (round > limit || isKnownMark(run, mark)) {
      if (mark !== undefined) noteStuck(d, slot, run, input.cause);
      return refusedEnding(input);
    }
    const count = intake ? { intakeRounds: round } : { gateRounds: round };
    await ctx.use(patchRun(d, slot, (record) => withMark({ ...record, ...count }, mark)));
    await ctx.use(patchSlot(d.state, slot, (record) => ({ ...record, phase: 'running' })));
    const followUp = await ctx.use(
      d.followUp({
        slot,
        kind: input.effectsDone === undefined ? 'gate' : 'refused',
        lines: input.lines,
        files: input.files,
        effectsDone: input.effectsDone ?? run.effectsDone,
        ...(input.gate === undefined ? {} : { gate: input.gate }),
      }),
    );
    return { kind: 'out', value: { kind: 'follow-up', followUp } };
  });
}

export function runnerFileOf(
  d: Pick<FinishDeps, 'files'>,
  runDir: string,
  name: string,
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('runner-file')(async (ctx) => {
    const read = await ctx.use(d.files.readSafe(runDir, name, RUNNER_FILE_MAX));
    return read.kind === 'text' ? read.text : undefined;
  });
}
