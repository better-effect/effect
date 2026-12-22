import { argv } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import { op as coreOp, run } from '@better-effect/core';
import { main, measureCore } from './index.ts';

runMain(
  op('bench-core-entry')(async (context) => {
    process.exitCode = await context.use(
      op('bench-core-main')(
        async () =>
          await main(argv.slice(2), { measure: measureCore({ core: { op: coreOp, run } }) }),
      ),
    );
  }),
  { report: false, signals: [] },
);
