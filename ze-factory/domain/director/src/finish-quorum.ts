import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES } from '@better-effect/zf-model';
import type { ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import {
  BODY_MAX,
  QUORUM_BODY_FILE,
  questionOf,
  quorumRewriteOf,
  resolvedPathOf,
} from '@better-effect/zf-work-order';
import { checkSequence } from '@better-effect/zf-effects';
import type { Held } from './finish-common.ts';
import type { FinishDeps } from './finish-types.ts';

const QUESTION_NUMBER: Readonly<RegExp> = Object.freeze(/^##[ \t]+(Q(?:\d+|#\d+(?:-\d+)?)):/mu);

function questionBodyOf(
  d: FinishDeps,
  held: Held,
  result: ResultFile,
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('quorum-question-body')(async (ctx) => {
    const question = questionOf(result, held.run.issue);
    if (question === undefined) return undefined;
    const { runDir } = held.run;
    const inside = path.relative(runDir, resolvedPathOf(runDir, question.bodyFile));
    const read = await ctx.use(d.files.readSafe(runDir, inside, BODY_MAX));
    return read.kind === 'text' ? read.text : undefined;
  });
}

export function quorumIntake(
  d: FinishDeps,
  held: Held,
  order: WorkOrder,
  result: ResultFile,
): Op<ResultFile, StateError> {
  return op<{ errors: StateError }>('quorum-intake')(async (ctx) => {
    if (d.questionsToQuorum !== true) return result;
    const questionBody = await ctx.use(questionBodyOf(d, held, result));
    const found = quorumRewriteOf({
      result,
      state: order.state,
      issue: held.run.issue,
      vendor: order.vendor,
      runId: held.run.runId,
      effectsDone: held.run.effectsDone,
      questionBody,
    });
    if (found.kind === 'keep') return result;
    const problems = checkSequence(
      found.result.effects,
      d.table,
      found.result,
      order.state,
      held.run.effectsDone,
    );
    if (problems.length > 0) return result;
    const { runDir } = held.run;
    await ctx.use(d.files.write(runDir, QUORUM_BODY_FILE, found.body));
    await ctx.use(d.files.write(runDir, RUN_FILES.result, JSON.stringify(found.result)));
    d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'question-to-quorum',
      detail: {
        issue: held.run.issue,
        question: QUESTION_NUMBER.exec(questionBody ?? '')?.[1] ?? null,
      },
    });
    return found.result;
  });
}
