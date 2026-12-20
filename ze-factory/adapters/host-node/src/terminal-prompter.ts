import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { openLines } from './airlocks/terminal-io.ts';
import type { Lines, Streams } from './airlocks/terminal-io.ts';
import { PromptError } from '@better-effect/zf-model/internal/errors.ts';
import type { Prompter } from '@better-effect/zf-ports/internal/prompter.ts';

export const INPUT_ENDED = 'input ended';

export function terminalPrompter(streams: Streams): Prompter {
  let opened: Lines | undefined;
  const linesOf = (): Op<Lines, PromptError> =>
    op<{ errors: PromptError }>('terminal-lines')(async (ctx) => {
      opened ??= await ctx.use(openLines(streams));
      return opened;
    });
  return {
    ask: (question: string) =>
      op<{ errors: PromptError }>('terminal-ask')(async (ctx) => {
        const lines = await ctx.use(linesOf());
        lines.write(`${question} `);
        const answer = await lines.next();
        if (answer === undefined) {
          lines.close();
          return ctx.fail(new PromptError({ message: INPUT_ENDED }));
        }
        return answer;
      }),
    say: (line: string) => {
      streams.output.write(`${line}\n`);
    },
  };
}
