import { argv } from 'node:process';
import { NamedError, notImplemented, op, runMain } from '@better-effect/kernel';

class BoundariesExit extends NamedError('BoundariesExit')<{ readonly code: number }> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: BoundariesExit }>('check-boundaries-entry')(() => {
      return notImplemented();
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
