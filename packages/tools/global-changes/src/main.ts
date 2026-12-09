import { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { main } from './check-built-globals.ts';

const EXIT_CLEAN = 0;

class GlobalChangesExit extends NamedError('GlobalChangesExit')<{
  readonly code: number;
}> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: GlobalChangesExit }>('built-globals')(async (ctx) => {
      const code = await Promise.resolve(main(argv.slice(2), process.cwd()));
      return code === EXIT_CLEAN ? code : ctx.fail(new GlobalChangesExit({ code }));
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
