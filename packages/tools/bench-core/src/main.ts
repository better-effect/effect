import { argv } from 'node:process';
import { op as coreOp, run } from '@better-effect/core';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS, main, measureCore } from './index.ts';

class BenchCoreExit extends NamedError('BenchCoreExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: BenchCoreExit }>('bench-core-entry')(async (ctx) => {
    const code = await main(argv.slice(2), { measure: measureCore({ core: { op: coreOp, run } }) });
    return code === EXIT_PASS ? code : ctx.fail(new BenchCoreExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);
