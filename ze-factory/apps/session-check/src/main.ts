import { pid } from 'node:process';
import { DEFAULT_CLOCK, DEFAULT_SIGNALS, NamedError, op } from '@better-effect/kernel';
import { runTool } from '@better-effect/tools-entry';
import type { ToolInput } from '@better-effect/tools-entry';
import { EXIT_OF, sessionCheck } from './session-check.ts';

class CheckFailedError extends NamedError('CheckFailedError') {}
class CheckRefusedError extends NamedError('CheckRefusedError') {}
class CheckNotRunError extends NamedError('CheckNotRunError') {}
class CheckTimeLimitError extends NamedError('CheckTimeLimitError') {}

type EntryError = CheckFailedError | CheckRefusedError | CheckNotRunError | CheckTimeLimitError;

function errorOf(code: number): EntryError {
  if (code === EXIT_OF.refused) return new CheckRefusedError();
  if (code === EXIT_OF.busy) return new CheckNotRunError();
  if (code === EXIT_OF['time-limit']) return new CheckTimeLimitError();
  return new CheckFailedError();
}

runTool(
  op<{ deps: ToolInput; errors: EntryError }>('session-check-entry')(async (ctx) => {
    const { args, cwd } = ctx.deps;
    const ended = await ctx.use(
      sessionCheck({ words: args, folder: cwd, pid, clock: DEFAULT_CLOCK }),
    );
    console.log(ended.text);
    return ended.code === EXIT_OF.pass ? ended.code : ctx.fail(errorOf(ended.code));
  }),
  {
    CheckFailedError: EXIT_OF.fail,
    CheckRefusedError: EXIT_OF.refused,
    CheckNotRunError: EXIT_OF.busy,
    CheckTimeLimitError: EXIT_OF['time-limit'],
  },
  { signals: DEFAULT_SIGNALS, report: false },
);
