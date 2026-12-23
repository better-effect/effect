import { argv, stderr, stdout } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, planBaseCheck } from './plan-base-check.ts';

class PlanBaseCheckExit extends NamedError('PlanBaseCheckExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: PlanBaseCheckExit }>('plan-base-check-entry')(async (ctx) => {
    const { code, lines } = await ctx.use(planBaseCheck(argv.slice(2)));
    if (code === EXIT_PASS) {
      stdout.write(`${lines.join('\n')}\n`);
      return code;
    }
    stderr.write(`${lines.join('\n')}\n`);
    return ctx.fail(new PlanBaseCheckExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
