import { argv, cwd, env } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { workerServerRow } from './server-row.ts';
import { EXIT_PASS, workerReport } from './worker-report.ts';

class WorkerReportExit extends NamedError('WorkerReportExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: WorkerReportExit }>('worker-report-entry')(async (ctx) => {
    const args = argv.slice(2);
    const now = Date.now();
    const outcome = await ctx.use(workerReport(args, { env, cwd: cwd(), now }));
    const print = outcome.code === EXIT_PASS ? console.log : console.error;
    print(outcome.text);
    const row =
      outcome.code === EXIT_PASS ? await ctx.use(workerServerRow(args, env, now)) : undefined;
    if (row !== undefined) console.log(row);
    return outcome.code === EXIT_PASS
      ? outcome.code
      : ctx.fail(new WorkerReportExit({ code: outcome.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
