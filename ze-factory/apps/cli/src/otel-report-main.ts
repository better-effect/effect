import { argv, env } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, main, serverRow } from '@better-effect/tools-otel-report';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';

class OtelReportExit extends NamedError('OtelReportExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: OtelReportExit }>('otel-report-entry')(async (ctx) => {
    const args = argv.slice(2);
    const now = Date.now();
    const code = await ctx.use(main(OTEL_ENTRIES, args, env, now));
    if (code !== EXIT_PASS) return ctx.fail(new OtelReportExit({ code }));
    const row = await ctx.use(serverRow(args, env, now));
    if (row !== undefined) console.log(row);
    return code;
  }),
  { exitCode: (failure) => failure.code, report: false },
);
