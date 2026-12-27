import { argv } from 'node:process';
import { recover } from '@better-effect/core';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { readSafeFile } from '@better-effect/zf-host-node';
import type { StateError } from '@better-effect/zf-model';
import { checkResultArgs, checkResultFile } from './check-result.ts';
import type { CheckReport } from './check-result.ts';

const EXIT_OK = 0;
const EXIT_USAGE = 2;

class CheckResultExit extends NamedError('CheckResultExit')<{ readonly code: number }> {}

function unreadable(error: StateError): CheckReport {
  return { code: EXIT_USAGE, lines: [`check-result: ${error.message}`] };
}

runMain(
  op<{ errors: CheckResultExit }>('check-result-entry')(async (ctx) => {
    const args = checkResultArgs(argv.slice(2));
    if (args.kind === 'usage') {
      console.log(args.text);
      return ctx.fail(new CheckResultExit({ code: EXIT_USAGE }));
    }
    const report = await ctx.use(
      recover(checkResultFile({ readSafe: readSafeFile }, args.file), { StateError: unreadable }),
    );
    for (const line of report.lines) console.log(line);
    return report.code === EXIT_OK ? EXIT_OK : ctx.fail(new CheckResultExit({ code: report.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
