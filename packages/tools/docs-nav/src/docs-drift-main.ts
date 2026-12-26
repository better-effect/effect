import process, { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { getJson } from '@better-effect/tools-io/github-io';
import { EXIT_REPORT, main } from './docs-drift.ts';

class DocsDriftExit extends NamedError('DocsDriftExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: DocsDriftExit }>('docs-drift-entry')(async (ctx) => {
    const code = await main(argv.slice(2), process.cwd(), process.env['GITHUB_TOKEN'], getJson);
    return code === EXIT_REPORT ? code : ctx.fail(new DocsDriftExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
