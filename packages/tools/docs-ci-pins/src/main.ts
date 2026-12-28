import { NamedError, op } from '@better-effect/kernel';
import { runTool } from '@better-effect/tools-entry';
import type { ToolInput } from '@better-effect/tools-entry';
import { EXIT_PASS, EXIT_PROBLEMS, EXIT_USAGE, main } from './docs-ci-pins.ts';

class PinProblemsError extends NamedError('PinProblemsError')<{ readonly message: string }> {}

class PinUsageError extends NamedError('PinUsageError')<{ readonly message: string }> {}

const checkPins = op<{ errors: PinProblemsError | PinUsageError; deps: ToolInput }>('docs-ci-pins')(
  async (ctx) => {
    const code = await Promise.resolve(main(ctx.deps.args, ctx.deps.cwd, console.log));
    if (code === EXIT_PASS) return code;
    const message = `docs-ci-pins exits with ${String(code)}`;
    return ctx.fail(
      code === EXIT_USAGE ? new PinUsageError({ message }) : new PinProblemsError({ message }),
    );
  },
);

runTool(
  checkPins,
  { PinProblemsError: EXIT_PROBLEMS, PinUsageError: EXIT_USAGE },
  { report: false },
);
