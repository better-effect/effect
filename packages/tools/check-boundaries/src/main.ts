import { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_OK, main } from './check-boundaries.ts';

class BoundariesExit extends NamedError('BoundariesExit')<{ readonly code: number }> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: BoundariesExit }>('check-boundaries-entry')(async (ctx) => {
      const code = await ctx.use(main(argv.slice(2), process.cwd()));
      return code === EXIT_OK ? code : ctx.fail(new BoundariesExit({ code }));
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
