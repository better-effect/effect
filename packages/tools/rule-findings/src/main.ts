import { argv, stderr, stdout } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { SOURCES } from './airlocks/rule-findings-io.ts';
import { EXIT_PASS, run } from './rule-findings.ts';

class RuleFindingsExit extends NamedError('RuleFindingsExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: RuleFindingsExit }>('rule-findings-entry')(async (ctx) => {
    const { code, lines } = await ctx.use(run(argv.slice(2), SOURCES));
    if (code === EXIT_PASS) {
      stdout.write(`${lines.join('\n')}\n`);
      return code;
    }
    stderr.write(`${lines.join('\n')}\n`);
    return ctx.fail(new RuleFindingsExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
