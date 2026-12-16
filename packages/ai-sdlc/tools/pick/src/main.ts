import { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, pick } from './pick.ts';

class PickExit extends NamedError('PickExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: PickExit }>('pick-entry')(async (ctx) => {
    const outcome = await ctx.use(pick(argv.slice(2)));
    const print = outcome.code === EXIT_PASS ? console.log : console.error;
    print(outcome.lines.join('\n'));
    for (const note of outcome.notes ?? []) console.error(note);
    return outcome.code === EXIT_PASS
      ? outcome.code
      : ctx.fail(new PickExit({ code: outcome.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
