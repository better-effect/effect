import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import type {
  Answer,
  AnswerLine,
  CheckFailed,
  EventName,
  StateError,
} from '@better-effect/zf-model';
import type { AnswerFile, Prompter } from '@better-effect/zf-ports';
import { offeredModel } from '@better-effect/zf-eligibility';
import { answerFailure } from './ask-kit.ts';
import type { UsableHarness } from './checks.ts';
import { answerProblem, decodeAnswer } from './choose.ts';
import { replacementFor } from './model-family.ts';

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
  return (line) => {
    const found = usable.find((item) => item.harness.id === line.harness);
    return found !== undefined && offeredModel(found.offer, line.model) !== undefined;
  };
}

export interface Replaced {
  readonly line: AnswerLine;
  readonly to: string;
}

export function mendedAnswer(
  answer: Answer,
  usable: readonly UsableHarness[],
  leftOut: readonly string[],
): { readonly answer: Answer; readonly replaced: readonly Replaced[] } {
  const allowed = offered(usable);
  const replaced: Replaced[] = [];
  const lines = answer.lines.map((line) => {
    if (leftOut.includes(line.harness) || allowed(line)) return line;
    const kept = usable.find((item) => item.harness.id === line.harness)?.offer.kept ?? [];
    const taken = answer.lines
      .filter((each) => each.harness === line.harness)
      .map((each) => each.model)
      .concat(replaced.filter((each) => each.line.harness === line.harness).map((each) => each.to));
    const found = replacementFor(line, kept, taken);
    if (found === undefined) return line;
    replaced.push({ line, to: found.model });
    return { ...line, model: found.model };
  });
  return { answer: replaced.length === 0 ? answer : { ...answer, lines }, replaced };
}

export interface RestartDeps {
  readonly answers: AnswerFile;
  readonly prompter: Prompter;
  readonly now: () => number;
  readonly event: (line: string) => Op<void>;
}

export function eventTextOf(
  at: number,
  event: EventName,
  detail: Readonly<Record<string, string | number>>,
): string {
  return JSON.stringify({ at: isoOf(at), event, detail });
}

function announced(
  deps: RestartDeps,
  input: {
    readonly trimmed: RestartAnswer;
    readonly replaced: readonly Replaced[];
    readonly leftOut: readonly string[];
  },
): Op<void> {
  const { trimmed, replaced, leftOut } = input;
  return op('restart-announced')(async (ctx) => {
    for (const line of trimmed.answer.lines.filter((each) => leftOut.includes(each.harness))) {
      deps.prompter.say(
        `restart: ${line.harness} is left out by its checks, so its slots wait and are probed`,
      );
    }
    for (const each of replaced) {
      deps.prompter.say(
        `restart: ${each.line.harness} no longer offers ${each.line.model}, so its line moves to ${each.to}`,
      );
      await ctx.use(
        deps.event(
          eventTextOf(deps.now(), 'model-replaced', {
            harness: each.line.harness,
            from: each.line.model,
            to: each.to,
            workers: each.line.workers,
          }),
        ),
      );
    }
    for (const line of trimmed.dropped) {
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
  });
}

export function readForRestart(
  input: {
    readonly login: string;
    readonly usable: readonly UsableHarness[];
    readonly leftOut?: readonly string[];
  },
  deps: RestartDeps,
): Op<Answer, CheckFailed | StateError> {
  return op<{ errors: CheckFailed | StateError }>('read-for-restart')(async (ctx) => {
    const text = await ctx.use(deps.answers.read());
    if (text === undefined) {
      return ctx.fail(answerFailure('there is no saved answer to restart with', RESTART_FIX));
    }
    const decoded = decodeAnswer(text);
    if (decoded.kind !== 'ok') return ctx.fail(decoded.error);
    const leftOut = input.leftOut ?? [];
    const allowed = offered(input.usable);
    const mended = mendedAnswer(decoded.value, input.usable, leftOut);
    const trimmed = answerForRestart(
      mended.answer,
      (line) => leftOut.includes(line.harness) || allowed(line),
    );
    if (trimmed.kind !== 'ok') return ctx.fail(trimmed.error);
    await ctx.use(announced(deps, { trimmed: trimmed.value, replaced: mended.replaced, leftOut }));
    const checked = {
      ...trimmed.value.answer,
      lines: trimmed.value.answer.lines.filter((line) => !leftOut.includes(line.harness)),
    };
    const problem =
      checked.lines.length === 0 ? undefined : answerProblem(checked, input.login, input.usable);
    if (problem !== undefined) {
      return ctx.fail(answerFailure(`the saved answer does not fit: ${problem}`, RESTART_FIX));
    }
    if (mended.replaced.length > 0) await ctx.use(deps.answers.write(mended.answer));
    return trimmed.value.answer;
  });
}
