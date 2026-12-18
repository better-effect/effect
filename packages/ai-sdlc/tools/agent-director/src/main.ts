import { argv, stderr, stdout } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import { listenSignals } from './airlocks/signals.ts';
import { USAGE } from './cli.ts';
import { exitCodeOf, failLine, UsageError } from './errors.ts';
import type { DirectorFailure } from './errors.ts';

export const NOT_BUILT = 'the agent-director is not built yet';

const HELP_FLAGS: readonly string[] = Object.freeze(['--help', '-h']);

async function write(stream: NodeJS.WriteStream, text: string): Promise<void> {
  await new Promise<void>((resolve) => {
    stream.write(`${text}\n`, () => {
      resolve();
    });
  });
}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: DirectorFailure }>('agent-director-entry')(async (task) => {
      if (argv.slice(2).some((word) => HELP_FLAGS.includes(word))) {
        await write(stdout, USAGE);
        return 0;
      }
      const listener = listenSignals();
      listener.close();
      await write(stderr, failLine(NOT_BUILT, 'run pnpm contribute --help'));
      return task.fail(new UsageError({ message: NOT_BUILT }));
    }),
    { exitCode: exitCodeOf, report: false, signals: [] },
  );
}
