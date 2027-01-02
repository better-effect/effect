import { argv, cwd } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_OK, main } from './new-package.ts';

class NewPackageExit extends NamedError('NewPackageExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: NewPackageExit }>('new-package-entry')(async (ctx) => {
    const code = await main(argv.slice(2), cwd());
    return code === EXIT_OK ? code : ctx.fail(new NewPackageExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);
