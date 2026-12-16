import { argv, env } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, main } from './otel-report.ts';

class OtelReportExit extends NamedError('OtelReportExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: OtelReportExit }>('otel-report-entry')(async (ctx) => {
    const code = await ctx.use(main(argv.slice(2), env, Date.now()));
    return code === EXIT_PASS ? code : ctx.fail(new OtelReportExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);
