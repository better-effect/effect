import { DEFAULT_SIGNALS, NamedError, op } from '@better-effect/kernel';
import { runTool } from '@better-effect/tools-entry';
import type { ToolInput } from '@better-effect/tools-entry';
import { EXIT_FAILURE, EXIT_PASS, EXIT_USAGE, pick } from './pick.ts';

class PickUsageError extends NamedError('PickUsageError') {}
class PickFailedError extends NamedError('PickFailedError') {}

runTool(
  op<{ deps: ToolInput; errors: PickUsageError | PickFailedError }>('pick-entry')(async (ctx) => {
    const outcome = await ctx.use(pick(ctx.deps.args));
    const print = outcome.code === EXIT_PASS ? console.log : console.error;
    print(outcome.lines.join('\n'));
    for (const note of outcome.notes ?? []) console.error(note);
    if (outcome.code === EXIT_PASS) return outcome.code;
    return ctx.fail(outcome.code === EXIT_USAGE ? new PickUsageError() : new PickFailedError());
  }),
  { PickUsageError: EXIT_USAGE, PickFailedError: EXIT_FAILURE },
  { signals: DEFAULT_SIGNALS, report: false },
);
