import { argv, stderr, stdout } from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { EXIT_PASS } from '@better-effect/tools-plan-base-check';
import { planShape } from './plan-shape.ts';

class PlanShapeExit extends NamedError('PlanShapeExit')<{ readonly code: number }> {}

runMain(
  op<{ errors: PlanShapeExit }>('plan-shape-entry')(async (ctx) => {
    const outcome = await ctx.use(planShape(argv.slice(2)));
    const passed = outcome.code === EXIT_PASS;
    const stream = passed ? stdout : stderr;
    stream.write(`${outcome.lines.join('\n')}\n`);
    return passed ? outcome.code : ctx.fail(new PlanShapeExit({ code: outcome.code }));
  }),
  { exitCode: (failure) => failure.code, report: false },
);
