import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import { runTool, TOOL_FAILURE_EXIT_CODE } from '@better-effect/tools-entry';
import type { ToolInput } from '@better-effect/tools-entry';
import { ToolIoError } from '@better-effect/tools-io';
import { ghCall } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import { auditDependencies } from './index.ts';

function toToolIoError(failure: GhFailure): ToolIoError {
  return new ToolIoError({ message: failure.message, cause: failure });
}

runTool(
  op<{ deps: ToolInput; errors: ToolIoError }>('dependency-audit')(async (ctx) => {
    const lines = await ctx.use(auditDependencies((args) => mapError(ghCall(args), toToolIoError)));
    console.log(lines.join('\n'));
  }),
  { ToolIoError: TOOL_FAILURE_EXIT_CODE },
);
