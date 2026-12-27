import { recover } from '@better-effect/core';
import { DEFAULT_SIGNALS, NamedError, op } from '@better-effect/kernel';
import { runTool } from '@better-effect/tools-entry';
import type { ToolInput } from '@better-effect/tools-entry';
import { readSafeFile } from '@better-effect/zf-host-node';
import type { StateError } from '@better-effect/zf-model';
import { checkResultArgs, checkResultFile } from './check-result.ts';
import type { CheckReport } from './check-result.ts';

const EXIT_OK = 0;
const EXIT_PROBLEMS = 1;
const EXIT_USAGE = 2;

class ResultProblemsError extends NamedError('ResultProblemsError') {}
class ResultNotCheckedError extends NamedError('ResultNotCheckedError') {}

type EntryError = ResultProblemsError | ResultNotCheckedError;

function unreadable(error: StateError): CheckReport {
  return { code: EXIT_USAGE, lines: [`check-result: ${error.message}`] };
}

runTool(
  op<{ deps: ToolInput; errors: EntryError }>('check-result-entry')(async (ctx) => {
    const args = checkResultArgs(ctx.deps.args);
    if (args.kind === 'usage') {
      console.log(args.text);
      return ctx.fail(new ResultNotCheckedError());
    }
    const report = await ctx.use(
      recover(checkResultFile({ readSafe: readSafeFile }, args.file), { StateError: unreadable }),
    );
    for (const line of report.lines) console.log(line);
    if (report.code === EXIT_OK) return EXIT_OK;
    return ctx.fail(
      report.code === EXIT_USAGE ? new ResultNotCheckedError() : new ResultProblemsError(),
    );
  }),
  { ResultProblemsError: EXIT_PROBLEMS, ResultNotCheckedError: EXIT_USAGE },
  { signals: DEFAULT_SIGNALS, report: false },
);
