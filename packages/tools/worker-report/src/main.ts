import { argv, cwd, env } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, workerReport } from './worker-report.ts';

class WorkerReportExit extends NamedError('WorkerReportExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: WorkerReportExit }>('worker-report-entry')(async (ctx) => {
    const outcome = await ctx.use(
      workerReport(argv.slice(2), { env, cwd: cwd(), now: Date.now() }),
    );
    const print = outcome.code === EXIT_PASS ? console.log : console.error;
    print(outcome.text);
    return outcome.code === EXIT_PASS
      ? outcome.code
      : ctx.fail(new WorkerReportExit({ code: outcome.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
