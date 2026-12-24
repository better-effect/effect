import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { openLines } from './airlocks/terminal-io.ts';
import type { Lines, Streams } from './airlocks/terminal-io.ts';
import { runMenu } from './airlocks/terminal-menu.ts';
import { canMenu } from './menu-keys.ts';
import { PromptError } from '@better-effect/zf-model';
import type { Prompter } from '@better-effect/zf-ports';

export const INPUT_ENDED = 'input ended';

export function terminalPrompter(streams: Streams): Required<Prompter> {
  let opened: Lines | undefined;
  const close = (): void => {
    opened?.close();
    opened = undefined;
  };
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
    choose: (question: string, options: readonly string[]) =>
      op<{ errors: PromptError }>('terminal-choose')(async (ctx) => {
        if (!canMenu(streams.input)) return undefined;
        close();
        return await ctx.use(runMenu(streams, question, options));
      }),
    close,
  };
}
