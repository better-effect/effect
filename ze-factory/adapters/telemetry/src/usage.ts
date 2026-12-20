import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseLine } from '@better-effect/zf-harness-contract/otel';
import { logOwnerOf } from './events.ts';
import { HARNESS_TELEMETRY } from './harnesses/index.ts';
import type { UsageEvent } from './model.ts';
import { logRecordsOf } from './otlp.ts';
import type { LogRecord } from './otlp.ts';
import { traceFilesSince } from './airlocks/otel-files.ts';
import { scanMarkedLines, scanWindow } from './scan.ts';

export const LOG_USAGE_MARKS: readonly string[] = Object.freeze(
  HARNESS_TELEMETRY.flatMap((entry) => entry.logs?.marks ?? []),
);
export const TRACE_USAGE_MARKS: readonly string[] = Object.freeze(
  HARNESS_TELEMETRY.flatMap((entry) => entry.traces?.marks ?? []),
);
export const USAGE_MARKS: readonly string[] = Object.freeze([
  ...LOG_USAGE_MARKS,
  ...TRACE_USAGE_MARKS,
]);

export function usageOfRecord(record: LogRecord): UsageEvent | undefined {
  return logOwnerOf(record.service)?.logs.usage(record);
}

export function usageOfLine(line: unknown): readonly UsageEvent[] {
  return HARNESS_TELEMETRY.flatMap((entry) => entry.traces?.usage(line) ?? []);
}

const byTime = (first: UsageEvent, second: UsageEvent): number => first.time - second.time;

export const traceUsageEvents = (directory: string, since: number): Op<readonly UsageEvent[]> =>
  op('trace-usage-events')(async (ctx) => {
    const found: UsageEvent[] = [];
    const traces = traceFilesSince(directory, since);
    await ctx.use(
      scanMarkedLines(traces.kind === 'ok' ? traces.value : [], TRACE_USAGE_MARKS, (line) => {
        for (const event of usageOfLine(parseLine(line))) {
          if (event.time >= since) found.push(event);
        }
      }),
    );
    return found.toSorted(byTime);
  });

export function mergedUsage(
  logs: readonly UsageEvent[],
  traces: readonly UsageEvent[],
): readonly UsageEvent[] {
  return [...logs, ...traces].toSorted(byTime);
}

function isUsageLine(line: string): boolean {
  return USAGE_MARKS.some((mark) => line.includes(mark));
}

export function usageEvents(directory: string, since: number): Op<readonly UsageEvent[]> {
  return op('usage-events')(async (ctx) => {
    const found: UsageEvent[] = [];
    const add = (event: UsageEvent | undefined): void => {
      if (event !== undefined && event.time >= since) found.push(event);
    };
    await ctx.use(
      scanWindow(
        directory,
        since,
        (line) => {
          if (!isUsageLine(line)) return;
          for (const record of logRecordsOf(parseLine(line))) add(usageOfRecord(record));
        },
        (line) => {
          if (!isUsageLine(line)) return;
          for (const event of usageOfLine(parseLine(line))) add(event);
        },
      ),
    );
    return found.toSorted((first, second) => first.time - second.time);
  });
}
