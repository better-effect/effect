import { argv } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { main } from './behaviour-coverage.ts';

const EXIT_PASSED = 0;

class BehaviourCoverageExit extends NamedError('BehaviourCoverageExit')<{
  readonly code: number;
}> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: BehaviourCoverageExit }>('behaviour-coverage-entry')(async (ctx) => {
      const code = await main(argv.slice(2), process.cwd());
      return code === EXIT_PASSED ? code : ctx.fail(new BehaviourCoverageExit({ code }));
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
