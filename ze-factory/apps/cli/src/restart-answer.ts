import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import type { Answer, AnswerLine, CheckFailed, StateError } from '@better-effect/zf-model';
import type { AnswerFile, Prompter } from '@better-effect/zf-ports';
import { answerFailure } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { answerProblem, decodeAnswer } from './choose.ts';

export const RESTART_FIX = 'run pnpm contribute --setup once';

export interface RestartAnswer {
  readonly answer: Answer;
  readonly dropped: readonly AnswerLine[];
}

export function answerForRestart(
  answer: Answer,
  allowed: (line: AnswerLine) => boolean,
): OpResult<RestartAnswer, CheckFailed> {
  const kept = answer.lines.filter((line) => allowed(line));
  const dropped = answer.lines.filter((line) => !allowed(line));
  if (kept.length === 0) {
    return err(answerFailure('no model of answer.json is allowed', RESTART_FIX));
  }
  return ok({ answer: dropped.length === 0 ? answer : { ...answer, lines: kept }, dropped });
}

export function offered(usable: readonly UsableHarness[]): (line: AnswerLine) => boolean {
  return (line) =>
    usable
      .find((item) => item.harness.id === line.harness)
      ?.offer.kept.some((model) => model.model === line.model) === true;
}

export interface RestartDeps {
  readonly answers: AnswerFile;
  readonly prompter: Prompter;
  readonly now: () => number;
  readonly event: (line: string) => Op<void>;
}

export function eventTextOf(
  at: number,
  event: string,
  detail: Readonly<Record<string, string | number>>,
): string {
  return JSON.stringify({ at: isoOf(at), event, detail });
}

export function readForRestart(
  input: { readonly login: string; readonly usable: readonly UsableHarness[] },
  deps: RestartDeps,
): Op<Answer, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-for-restart')(async (ctx) => {
    const text = await ctx.use(deps.answers.read());
    if (text === undefined) {
      return ctx.fail(answerFailure('there is no saved answer to restart with', RESTART_FIX));
    }
    const decoded = decodeAnswer(text);
    if (decoded.kind !== 'ok') return ctx.fail(decoded.error);
    const trimmed = answerForRestart(decoded.value, offered(input.usable));
    if (trimmed.kind !== 'ok') return ctx.fail(trimmed.error);
    for (const line of trimmed.value.dropped) {
      deps.prompter.say(
        `restart: ${line.harness} no longer offers ${line.model}, so its line is dropped`,
      );
      await ctx.use(
        deps.event(
          eventTextOf(deps.now(), 'model-gone', {
            harness: line.harness,
            model: line.model,
            workers: line.workers,
          }),
        ),
      );
    }
    const problem = answerProblem(trimmed.value.answer, input.login, input.usable);
    return problem === undefined
      ? trimmed.value.answer
      : ctx.fail(answerFailure(`the saved answer does not fit: ${problem}`, RESTART_FIX));
  });
}
