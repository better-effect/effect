import { argv, stderr, stdout } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, run, SOURCES } from './plan-readers.ts';

class PlanReadersExit extends NamedError('PlanReadersExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: PlanReadersExit }>('plan-readers-entry')(async (ctx) => {
    const { code, lines } = await ctx.use(run(argv.slice(2), SOURCES));
    if (code === EXIT_PASS) {
      stdout.write(`${lines.join('\n')}\n`);
      return code;
    }
    stderr.write(`${lines.join('\n')}\n`);
    return ctx.fail(new PlanReadersExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
