import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES, STOP_CAUSE, attempt } from '@better-effect/zf-model';
import type {
  ResultEffect,
  ResultFile,
  WorkOrder,
  WorkState,
  StateError,
} from '@better-effect/zf-model';
import { endingOf, roundOrFail, runnerFileOf } from './finish-common.ts';
import { ENDING_FILE, storedEndingOf } from './finish-close-ending.ts';
import type { Held, Step } from './finish-common.ts';
import { settledBaseOf } from './change-handoff.ts';
import { quorumIntake } from './finish-quorum.ts';
import { questionsNumbered } from './question-number.ts';
import { RELEASE_REASON_OF } from './finish-state.ts';
import type { FinishDeps, FinishRequest } from './finish-types.ts';
import { isWorkOrder, decodeResult, problemsText, readResult } from '@better-effect/zf-work-order';
import { checkSequence } from '@better-effect/zf-effects';

export const ACCEPTED_FILE = 'result-accepted.json';

export type Intake =
  | { readonly kind: 'result'; readonly result: ResultFile }
  | Exclude<Step, { readonly kind: 'go' }>;

export function orderOf(
  deps: Pick<FinishDeps, 'files'>,
  runDir: string,
): Op<WorkOrder | undefined, StateError> {
  return op<{ errors: StateError }>('read-order')(async (ctx) => {
    const text = await ctx.use(runnerFileOf(deps, runDir, RUN_FILES.order));
    if (text === undefined) return undefined;
    const parsed = parseJson(text);
    return parsed.kind === 'ok' && isWorkOrder(parsed.value) ? parsed.value : undefined;
  });
}

function acceptedPrefix(
  deps: FinishDeps,
  run: Held['run'],
): Op<readonly ResultEffect[], StateError> {
  return op<{ errors: StateError }>('accepted-prefix')(async (ctx) => {
    const text = await ctx.use(runnerFileOf(deps, run.runDir, ACCEPTED_FILE));
    if (text === undefined) return [];
    const parsed = parseJson(text);
    const result = parsed.kind === 'ok' ? decodeResult(parsed.value) : undefined;
    return result === undefined ? [] : result.effects.slice(0, run.effectsDone);
  });
}

function madeResult(request: FinishRequest, run: Held['run']): ResultFile | undefined {
  const made = request.made;
  return made === undefined
    ? undefined
    : {
        version: 1,
        runId: run.runId,
        outcome: made.outcome,
        releaseReason: made.releaseReason,
        step: run.step,
        summary: made.routeLine,
        effects: made.effects,
        trace: { read: made.read, offPath: [] },
      };
}

function storedEnding(deps: FinishDeps, held: Held): Op<Intake, StateError> {
  return op<{ errors: StateError }>('stored-ending')(async (ctx) => {
    const text = await ctx.use(attempt(runnerFileOf(deps, held.run.runDir, ENDING_FILE)));
    const kept = storedEndingOf(text.kind === 'ok' ? text.value : undefined, held.run);
    return {
      kind: 'ending',
      ending:
        kept ??
        endingOf({
          outcome: held.run.outcome ?? 'failed',
          releaseReason: held.run.releaseReason ?? undefined,
          cause: held.run.cause ?? undefined,
          keepWorktree: held.run.outcome === 'failed' || held.run.outcome === 'stopped',
        }),
    };
  });
}

function directEnding(request: FinishRequest): Intake {
  const outcome = request.outcome ?? 'failed';
  return {
    kind: 'ending',
    ending: endingOf({
      outcome,
      releaseReason: RELEASE_REASON_OF[outcome],
      cause: request.cause,
      reason: request.reason,
      keepWorktree: request.keepWorktree ?? outcome === 'failed',
    }),
  };
}

function checked(
  deps: FinishDeps,
  held: Held,
  result: ResultFile,
  state: WorkState,
): Op<Intake, StateError> {
  return op<{ errors: StateError }>('intake-checked')(async (ctx) => {
    const problems = checkSequence(result.effects, deps.table, result, state, held.run.effectsDone);
    if (problems.length > 0) {
      const step = await ctx.use(
        roundOrFail(deps, held.slot.slot, held.run, {
          cause: 'result-invalid',
          budget: 'intake',
          facts: problems.map((problem) => JSON.stringify(problem)),
          lines: [problemsText(problems, (held.run.intakeRounds ?? 0) + 1)],
          files: [],
          effectsDone: held.run.effectsDone,
        }),
      );
      return step;
    }
    await ctx.use(deps.files.write(held.run.runDir, ACCEPTED_FILE, JSON.stringify(result)));
    return { kind: 'result', result };
  });
}

function readStep(deps: FinishDeps, held: Held, order: WorkOrder): Op<Intake, StateError> {
  return op<{ errors: StateError }>('intake-read')(async (ctx) => {
    const done = await ctx.use(acceptedPrefix(deps, held.run));
    const read = await ctx.use(
      readResult(deps.files, {
        runId: held.run.runId,
        state: order.state,
        issue: held.run.issue,
        vendor: order.vendor,
        runDir: held.run.runDir,
        allowed: order.allowedEffects,
        done,
        settledBase: settledBaseOf(held.run),
        pickPosted: done.some((effect) => effect.kind === 'comment' && effect.marker === 'pick'),
        prefixes: [order.mainClone, ...(order.worktree === null ? [] : [order.worktree.path])],
      }),
    );
    if (read.kind === 'missing') {
      return {
        kind: 'ending',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: 'result-missing',
          keepWorktree: true,
        }),
      };
    }
    if (read.kind === 'ok') {
      await ctx.use(questionsNumbered(deps, held, read.result));
      const result = await ctx.use(quorumIntake(deps, held, order, read.result));
      return ctx.use(checked(deps, held, result, order.state));
    }
    const step = await ctx.use(
      roundOrFail(deps, held.slot.slot, held.run, {
        cause: 'result-invalid',
        budget: 'intake',
        facts: read.problems.map((problem) => JSON.stringify(problem)),
        lines: [problemsText(read.problems, (held.run.intakeRounds ?? 0) + 1)],
        files: [],
        effectsDone: held.run.effectsDone,
      }),
    );
    return step;
  });
}

export function intakeOf(
  deps: FinishDeps,
  request: FinishRequest,
  held: Held,
  order: WorkOrder | undefined,
): Op<Intake, StateError> {
  return op<{ errors: StateError }>('finish-intake')(async (ctx) => {
    if (held.run.outcome !== null) return ctx.use(storedEnding(deps, held));
    if (request.from === 'release') return directEnding(request);
    if (order === undefined) {
      return {
        kind: 'ending',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: 'work-order-missing',
          keepWorktree: true,
        }),
      };
    }
    const made = request.from === 'made' ? madeResult(request, held.run) : undefined;
    if (made !== undefined) return { kind: 'result', result: made };
    const intake = await ctx.use(readStep(deps, held, order));
    if (intake.kind !== 'result') return intake;
    const stoppedPause = intake.result.outcome === 'paused' && request.stopping !== 'none';
    return stoppedPause
      ? {
          kind: 'ending',
          ending: endingOf({
            outcome: 'stopped',
            releaseReason: 'stopped',
            cause: STOP_CAUSE,
            keepWorktree: true,
          }),
        }
      : intake;
  });
}
