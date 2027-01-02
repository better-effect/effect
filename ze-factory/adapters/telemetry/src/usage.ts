import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseLine } from '@better-effect/zf-harness-contract/otel';
import { logOwnerOf } from './events.ts';
import type {
  HarnessTelemetry,
  LogRecord,
  UsageEvent,
} from '@better-effect/zf-harness-contract/otel';
import { logRecordsOf } from './otlp.ts';
import { scanWindow } from './scan.ts';

export function logUsageMarks(entries: readonly HarnessTelemetry[]): readonly string[] {
  return entries.flatMap((entry) => entry.logs?.marks ?? []);
}

export function traceUsageMarks(entries: readonly HarnessTelemetry[]): readonly string[] {
  return entries.flatMap((entry) => entry.traces?.marks ?? []);
}

export function usageMarks(entries: readonly HarnessTelemetry[]): readonly string[] {
  return [...logUsageMarks(entries), ...traceUsageMarks(entries)];
}

export function usageOfRecord(
  entries: readonly HarnessTelemetry[],
  record: LogRecord,
): UsageEvent | undefined {
  return logOwnerOf(entries, record.service)?.logs.usage(record);
}

export function usageOfLine(
  entries: readonly HarnessTelemetry[],
  line: unknown,
): readonly UsageEvent[] {
  return entries.flatMap((entry) => entry.traces?.usage(line) ?? []);
}

const byTime = (first: UsageEvent, second: UsageEvent): number => first.time - second.time;

export function mergedUsage(
  logs: readonly UsageEvent[],
  traces: readonly UsageEvent[],
): readonly UsageEvent[] {
  return [...logs, ...traces].toSorted(byTime);
}

function isUsageLine(line: string, marks: readonly string[]): boolean {
  return marks.some((mark) => line.includes(mark));
}

export function usageEvents(
  entries: readonly HarnessTelemetry[],
  directory: string,
  since: number,
): Op<readonly UsageEvent[]> {
  const marks = usageMarks(entries);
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
          if (!isUsageLine(line, marks)) return;
          for (const record of logRecordsOf(parseLine(line))) add(usageOfRecord(entries, record));
        },
        (line) => {
          if (!isUsageLine(line, marks)) return;
          for (const event of usageOfLine(entries, parseLine(line))) add(event);
        },
      ),
    );
    return found.toSorted((first, second) => first.time - second.time);
  });
}
