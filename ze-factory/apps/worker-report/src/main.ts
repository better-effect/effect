import { env } from 'node:process';
import { all } from '@better-effect/core';
import { DEFAULT_SIGNALS, NamedError, op } from '@better-effect/kernel';
import { runTool } from '@better-effect/tools-entry';
import type { ToolInput } from '@better-effect/tools-entry';
import { workerServerRow } from './server-row.ts';
import { EXIT_FAILURE, EXIT_PASS, EXIT_USAGE, workerReport } from './worker-report.ts';

class WorkerReportUsageError extends NamedError('WorkerReportUsageError') {}
class WorkerReportFailedError extends NamedError('WorkerReportFailedError') {}

type EntryError = WorkerReportUsageError | WorkerReportFailedError;

runTool(
  op<{ deps: ToolInput; errors: EntryError }>('worker-report-entry')(async (ctx) => {
    const { args, cwd } = ctx.deps;
    const now = Date.now();
    const [outcome, row] = await ctx.use(
      all([workerReport(args, { env, cwd, now }), workerServerRow(args, env, now)]),
    );
    const print = outcome.code === EXIT_PASS ? console.log : console.error;
    print(outcome.text);
    if (outcome.code === EXIT_PASS && row !== undefined) console.log(row);
    if (outcome.code === EXIT_PASS) return outcome.code;
    return ctx.fail(
      outcome.code === EXIT_USAGE ? new WorkerReportUsageError() : new WorkerReportFailedError(),
    );
  }),
  { WorkerReportUsageError: EXIT_USAGE, WorkerReportFailedError: EXIT_FAILURE },
  { signals: DEFAULT_SIGNALS, report: false },
);
