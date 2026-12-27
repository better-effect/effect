import { argv, cwd, env } from 'node:process';
import { all } from '@better-effect/core';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { workerServerRow } from './server-row.ts';
import { EXIT_PASS, workerReport } from './worker-report.ts';

class WorkerReportExit extends NamedError('WorkerReportExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: WorkerReportExit }>('worker-report-entry')(async (ctx) => {
    const args = argv.slice(2);
    const now = Date.now();
    const [outcome, row] = await ctx.use(
      all([workerReport(args, { env, cwd: cwd(), now }), workerServerRow(args, env, now)]),
    );
    const print = outcome.code === EXIT_PASS ? console.log : console.error;
    print(outcome.text);
    if (outcome.code === EXIT_PASS && row !== undefined) console.log(row);
    return outcome.code === EXIT_PASS
      ? outcome.code
      : ctx.fail(new WorkerReportExit({ code: outcome.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
