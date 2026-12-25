import { argv, cwd, pid } from 'node:process';
import { DEFAULT_CLOCK, NamedError, op, runMain } from '@better-effect/kernel';
import { sessionCheck } from './session-check.ts';

class SessionCheckExit extends NamedError('SessionCheckExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: SessionCheckExit }>('session-check-entry')(async (ctx) => {
    const ended = await ctx.use(
      sessionCheck({ words: argv.slice(2), folder: cwd(), pid, clock: DEFAULT_CLOCK }),
    );
    console.log(ended.text);
    return ended.code === 0 ? ended.code : ctx.fail(new SessionCheckExit({ code: ended.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
