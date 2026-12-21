import { err, ok } from '@better-effect/kernel';
import { PromptError } from '@better-effect/zf-model/internal/errors.ts';
import type { Prompter } from '@better-effect/zf-ports/internal/prompter.ts';

export interface FakePrompter extends Prompter {
  readonly asked: readonly string[];
  readonly said: readonly string[];
}

export const PROMPT_END = 'end';

export function fakePrompter(answers: readonly string[]): FakePrompter {
  const asked: string[] = [];
  const said: string[] = [];
  let next = 0;
  return {
    asked,
    said,
    ask: (question) => async () => {
      asked.push(question);
      const answer = answers[next];
      next += 1;
      return Promise.resolve(
        answer === undefined || answer === PROMPT_END
          ? err(new PromptError({ message: 'input ended' }))
          : ok(answer),
      );
    },
    say: (line) => {
      said.push(line);
    },
  };
}
