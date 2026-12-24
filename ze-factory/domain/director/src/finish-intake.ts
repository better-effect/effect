import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES, STOP_CAUSE, attempt, isoOf } from '@better-effect/zf-model';
import type { ResultEffect, ResultFile, WorkOrder, StateError } from '@better-effect/zf-model';
import { endingOf, roundOrFail, runnerFileOf } from './finish-common.ts';
import { ENDING_FILE, storedEndingOf } from './finish-close-ending.ts';
import type { Held, Step } from './finish-common.ts';
import { quorumIntake } from './finish-quorum.ts';
import { RELEASE_REASON_OF } from './finish-state.ts';
import type { FinishDeps, FinishRequest } from './finish-types.ts';
import { isWorkOrder, decodeResult, problemsText, readResult } from '@better-effect/zf-work-order';
import { checkSequence } from '@better-effect/zf-effects';
import {
  ACCEPTED_FACTS_FILE,
  ACCEPTED_RESULT_FILE,
  HEAD_UNKNOWN,
  acceptedFactsText,
} from '@better-effect/zf-claims';

export const ACCEPTED_FILE = ACCEPTED_RESULT_FILE;

export type Intake =
  | { readonly kind: 'result'; readonly result: ResultFile }
  | Exclude<Step, { readonly kind: 'go' }>;

export function orderOf(
  d: Pick<FinishDeps, 'files'>,
  runDir: string,
): Op<WorkOrder | undefined, StateError> {
  return op<{ errors: StateError }>('read-order')(async (ctx) => {
    const text = await ctx.use(runnerFileOf(d, runDir, RUN_FILES.order));
    if (text === undefined) return undefined;
    const parsed = parseJson(text);
    return parsed.kind === 'ok' && isWorkOrder(parsed.value) ? parsed.value : undefined;
  });
}

function acceptedPrefix(d: FinishDeps, run: Held['run']): Op<readonly ResultEffect[], StateError> {
  return op<{ errors: StateError }>('accepted-prefix')(async (ctx) => {
    const text = await ctx.use(runnerFileOf(d, run.runDir, ACCEPTED_FILE));
    if (text === undefined) return [];
    const parsed = parseJson(text);
    const result = parsed.kind === 'ok' ? decodeResult(parsed.value) : undefined;
    return result === undefined ? [] : result.effects.slice(0, run.effectsDone);
  });
}

function madeResult(r: FinishRequest, run: Held['run']): ResultFile | undefined {
  const made = r.made;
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

function storedEnding(d: FinishDeps, held: Held): Op<Intake, StateError> {
  return op<{ errors: StateError }>('stored-ending')(async (ctx) => {
    const text = await ctx.use(attempt(runnerFileOf(d, held.run.runDir, ENDING_FILE)));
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

function directEnding(r: FinishRequest): Intake {
  const outcome = r.outcome ?? 'failed';
  return {
    kind: 'ending',
    ending: endingOf({
      outcome,
      releaseReason: RELEASE_REASON_OF[outcome],
      cause: r.cause,
      reason: r.reason,
      keepWorktree: r.keepWorktree ?? outcome === 'failed',
      extra: r.traceExtra ?? [],
    }),
  };
}

function acceptedFacts(d: FinishDeps, held: Held, stageLabel: string): Op<string> {
  return op('accepted-facts')(async (ctx) => {
    const worktree = held.run.worktree?.path;
    const read = worktree === undefined ? undefined : await ctx.use(attempt(d.git.head(worktree)));
    const head = read?.kind === 'ok' ? read.value : HEAD_UNKNOWN;
    return acceptedFactsText({
      runId: held.run.runId,
      issue: held.run.issue,
      state: held.run.state,
      agentId: held.slot.agentId,
      model: held.slot.model,
      at: isoOf(d.clock.now()),
      head: read === undefined ? null : head,
      stageLabel,
    });
  });
}

function checked(
  d: FinishDeps,
  held: Held,
  result: ResultFile,
  order: WorkOrder,
): Op<Intake, StateError> {
  return op<{ errors: StateError }>('intake-checked')(async (ctx) => {
    const problems = checkSequence(
      result.effects,
      d.table,
      result,
      order.state,
      held.run.effectsDone,
    );
    if (problems.length > 0) {
      const step = await ctx.use(
        roundOrFail(d, held.slot.slot, held.run, {
          cause: 'result-invalid',
          budget: 'intake',
          lines: [problemsText(problems, (held.run.intakeRounds ?? 0) + 1)],
          files: [],
          effectsDone: held.run.effectsDone,
        }),
      );
      return step;
    }
    await ctx.use(d.files.write(held.run.runDir, ACCEPTED_FILE, JSON.stringify(result)));
    const facts = await ctx.use(acceptedFacts(d, held, order.facts.stageLabel));
    await ctx.use(d.files.write(held.run.runDir, ACCEPTED_FACTS_FILE, facts));
    return { kind: 'result', result };
  });
}

function readStep(d: FinishDeps, held: Held, order: WorkOrder): Op<Intake, StateError> {
  return op<{ errors: StateError }>('intake-read')(async (ctx) => {
    const done = await ctx.use(acceptedPrefix(d, held.run));
    const read = await ctx.use(
      readResult(d.files, {
        runId: held.run.runId,
        state: order.state,
        issue: held.run.issue,
        vendor: order.vendor,
        runDir: held.run.runDir,
        allowed: order.allowedEffects,
        done,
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
      const result = await ctx.use(quorumIntake(d, held, order, read.result));
      return ctx.use(checked(d, held, result, order));
    }
    const step = await ctx.use(
      roundOrFail(d, held.slot.slot, held.run, {
        cause: 'result-invalid',
        budget: 'intake',
        lines: [problemsText(read.problems, (held.run.intakeRounds ?? 0) + 1)],
        files: [],
        effectsDone: held.run.effectsDone,
      }),
    );
    return step;
  });
}

export function intakeOf(
  d: FinishDeps,
  r: FinishRequest,
  held: Held,
  order: WorkOrder | undefined,
): Op<Intake, StateError> {
  return op<{ errors: StateError }>('finish-intake')(async (ctx) => {
    if (held.run.outcome !== null) return ctx.use(storedEnding(d, held));
    if (r.from === 'release') return directEnding(r);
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
    const made = r.from === 'made' ? madeResult(r, held.run) : undefined;
    if (made !== undefined) return { kind: 'result', result: made };
    const intake = await ctx.use(readStep(d, held, order));
    if (intake.kind !== 'result') return intake;
    const stoppedPause = intake.result.outcome === 'paused' && r.stopping !== 'none';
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
