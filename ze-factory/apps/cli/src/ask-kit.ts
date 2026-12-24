import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CheckFailed } from '@better-effect/zf-model';
import type { AnswerFile, Prompter } from '@better-effect/zf-ports';

export const MAX_WRONG_ANSWERS = 3;
export const ANSWER_CHECK = 'answer';
export const SETUP_FIX = 'run pnpm contribute --setup';

export interface AskDeps {
  readonly prompter: Prompter;
  readonly answers: AnswerFile;
  readonly now: () => number;
}

const WHOLE_NUMBER: Readonly<RegExp> = Object.freeze(/^\d+$/u);

export function answerFailure(message: string, fix: string): CheckFailed {
  return new CheckFailed({ check: ANSWER_CHECK, message, fix });
}

export const endedInput = (): CheckFailed =>
  answerFailure('the input ended', 'run pnpm contribute --setup in a terminal');

export function isEndedInput(error: CheckFailed): boolean {
  return error.check === ANSWER_CHECK && error.message === endedInput().message;
}

export function ask<T>(
  prompter: Prompter,
  question: string,
  parse: (text: string) => T | undefined,
  expected: string,
): Op<T, CheckFailed> {
  return op<{ errors: CheckFailed }>('ask-question')(async (ctx) => {
    for (let wrong = 0; wrong < MAX_WRONG_ANSWERS; wrong += 1) {
      const reply = (await ctx.use(mapError(prompter.ask(question), endedInput))).trim();
      const parsed = parse(reply);
      if (parsed !== undefined) return parsed;
      prompter.say(`contribute: "${reply}" is not valid. Expected ${expected}.`);
    }
    return ctx.fail(answerFailure('no valid answer', SETUP_FIX));
  });
}

export function choiceParser(size: number): (text: string) => number | undefined {
  return (text) => {
    const at = WHOLE_NUMBER.test(text) ? Number(text) : 0;
    return at >= 1 && at <= size ? at - 1 : undefined;
  };
}
