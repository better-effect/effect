import { env } from 'node:process';
import { DEFAULT_SIGNALS, NamedError, op } from '@better-effect/kernel';
import { runTool } from '@better-effect/tools-entry';
import type { ToolInput } from '@better-effect/tools-entry';
import {
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  main,
  serverRow,
} from '@better-effect/tools-otel-report';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';

class OtelReportUsageError extends NamedError('OtelReportUsageError') {}
class OtelReportFailedError extends NamedError('OtelReportFailedError') {}

type EntryError = OtelReportUsageError | OtelReportFailedError;

runTool(
  op<{ deps: ToolInput; errors: EntryError }>('otel-report-entry')(async (ctx) => {
    const { args } = ctx.deps;
    const now = Date.now();
    const code = await ctx.use(main(OTEL_ENTRIES, args, env, now));
    if (code !== EXIT_PASS) {
      return ctx.fail(
        code === EXIT_USAGE ? new OtelReportUsageError() : new OtelReportFailedError(),
      );
    }
    const row = await ctx.use(serverRow(args, env, now));
    if (row !== undefined) console.log(row);
    return code;
  }),
  { OtelReportUsageError: EXIT_USAGE, OtelReportFailedError: EXIT_FAILURE },
  { signals: DEFAULT_SIGNALS, report: false },
);
