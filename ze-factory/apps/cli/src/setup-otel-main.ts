import { argv, env } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import { setupOtel, t3TargetFor } from '@better-effect/tools-otel-report';
import {
  orderedTargets,
  OTEL_ENTRIES,
  OTEL_TARGETS,
  SETUP_CHECK_ORDER,
  SETUP_INSTALL_ORDER,
} from '@better-effect/zf-registry';
import { SetupError } from '@better-effect/zf-harness-contract/otel';

const EXIT_OK = 0;

runMain(
  op<{ errors: SetupError }>('setup-otel-entry')(async (ctx) => {
    const targets = [...OTEL_TARGETS, t3TargetFor(OTEL_ENTRIES)];
    const order = {
      check: orderedTargets(SETUP_CHECK_ORDER, targets),
      install: orderedTargets(SETUP_INSTALL_ORDER, targets),
    };
    const code = await ctx.use(setupOtel(argv.slice(2), env, ctx.now(), console.log, order));
    if (code !== EXIT_OK) return ctx.fail(new SetupError({ message: '', code }));
    return code;
  }),
  {
    exitCode: (failure) => failure.code,
    report: (result) => {
      if (result.kind === 'failure' && result.error.message !== '')
        console.error(result.error.message);
      if (result.kind === 'defect') console.error(result.defect);
    },
  },
);
