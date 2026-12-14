import { argv } from 'node:process';
import { NamedError, notImplemented, op, runMain } from '@better-effect/kernel';

class GlobalChangesExit extends NamedError('GlobalChangesExit')<{
  readonly code: number;
}> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: GlobalChangesExit }>('built-globals')(() => {
      return notImplemented();
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
