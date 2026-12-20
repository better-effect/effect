import { argv, env } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, main } from './otel-report.ts';
import { serverRow } from './server-report.ts';

class OtelReportExit extends NamedError('OtelReportExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: OtelReportExit }>('otel-report-entry')(async (ctx) => {
    const args = argv.slice(2);
    const now = Date.now();
    const code = await ctx.use(main(args, env, now));
    if (code !== EXIT_PASS) return ctx.fail(new OtelReportExit({ code }));
    const row = await ctx.use(serverRow(args, env, now));
    if (row !== undefined) console.log(row);
    return code;
  }),
  { exitCode: (failure) => failure.code, report: false },
);
