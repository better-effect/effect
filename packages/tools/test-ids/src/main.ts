import { argv } from 'node:process';
import { causeOf, NamedError, op, runMain, settle } from '@better-effect/kernel';
import { main } from './check-test-ids.ts';

const EXIT_PASSED = 0;
const EXIT_DEFECT = 1;

class TestIdsExit extends NamedError('TestIdsExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: TestIdsExit }>('test-ids-entry')(async (ctx) => {
    const settled = await ctx.use(
      settle(op('test-ids-check')(async () => main(argv.slice(2), process.cwd()))),
    );
    if (settled.kind !== 'ok') {
      console.error(causeOf(settled));
      return ctx.fail(new TestIdsExit({ code: EXIT_DEFECT }));
    }
    const code = settled.value;
    return code === EXIT_PASSED ? code : ctx.fail(new TestIdsExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);
