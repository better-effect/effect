import { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_OK, main } from './size-check.ts';

class SizeCheckExit extends NamedError('SizeCheckExit')<{
  readonly code: number;
}> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: SizeCheckExit }>('size-check-entry')(async (ctx) => {
      const code = await main(argv.slice(2), process.cwd());
      return code === EXIT_OK ? code : ctx.fail(new SizeCheckExit({ code }));
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
