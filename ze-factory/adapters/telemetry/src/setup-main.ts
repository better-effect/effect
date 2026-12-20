import { argv, env } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import { SetupError } from './errors.ts';
import { EXIT_OK } from './setup-context.ts';
import { setupOtel } from './setup-otel.ts';

runMain(
  op<{ errors: SetupError }>('setup-otel-entry')(async (ctx) => {
    const code = await ctx.use(setupOtel(argv.slice(2), env, ctx.now(), console.log));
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
