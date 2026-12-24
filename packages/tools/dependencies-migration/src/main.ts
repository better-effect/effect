import { argv, stderr, stdout } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, migrateDependencies } from './dependencies-migration.ts';

class MigrationExit extends NamedError('MigrationExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: MigrationExit }>('dependencies-migration-entry')(async (ctx) => {
    const outcome = await ctx.use(migrateDependencies(argv.slice(2)));
    const stream = outcome.code === EXIT_PASS ? stdout : stderr;
    stream.write(`${outcome.lines.join('\n')}\n`);
    return outcome.code === EXIT_PASS
      ? outcome.code
      : ctx.fail(new MigrationExit({ code: outcome.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
