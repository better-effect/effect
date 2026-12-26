import { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { runCli } from './render-migration-guide.ts';

const EXIT_PASSED = 0;

class MigrationGuideExit extends NamedError('MigrationGuideExit')<{
  readonly code: number;
}> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: MigrationGuideExit }>('migration-guide-entry')(async (ctx) => {
      const code = await runCli(argv.slice(2));
      return code === EXIT_PASSED ? code : ctx.fail(new MigrationGuideExit({ code }));
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
