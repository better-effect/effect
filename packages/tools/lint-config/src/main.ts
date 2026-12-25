import { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_OK, run } from './run.ts';

class LintConfigExit extends NamedError('LintConfigExit')<{ readonly code: number }> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: LintConfigExit }>('lint-config-entry')(async (ctx) => {
      const code = await run(argv.slice(2), process.cwd());
      return code === EXIT_OK ? code : ctx.fail(new LintConfigExit({ code }));
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
