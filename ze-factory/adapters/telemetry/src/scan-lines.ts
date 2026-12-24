import { parseLine } from '@better-effect/zf-harness-contract/otel';
import type {
  HarnessTelemetry,
  SessionEvent,
  UsageEvent,
} from '@better-effect/zf-harness-contract/otel';
import { sessionEventOf } from './events.ts';
import type { PromptLine } from './lean-model.ts';
import { logRecordsOf } from './otlp.ts';
import { logUsageMarks, usageOfLine, usageOfRecord } from './usage.ts';

export const PROMPT_MARK = 'user_prompt';

export function logMarks(entries: readonly HarnessTelemetry[]): readonly string[] {
  return [PROMPT_MARK, ...logUsageMarks(entries)];
}

function promptOf(event: SessionEvent | undefined): PromptLine | undefined {
  if (event?.kind !== 'prompt') return undefined;
  return {
    harness: event.key.harness,
    sessionID: event.key.sessionID,
    time: event.time,
    text: event.text,
  };
}

function addLogLine(
  entries: readonly HarnessTelemetry[],
  line: string,
  since: number,
  prompts: PromptLine[],
  usage: UsageEvent[],
): void {
  if (line === '') return;
  for (const record of logRecordsOf(parseLine(line))) {
    if (record.time < since) continue;
    const used = usageOfRecord(entries, record);
    if (used !== undefined) usage.push(used);
    const prompt = promptOf(sessionEventOf(entries, record));
    if (prompt !== undefined) prompts.push(prompt);
  }
}

function addTraceLine(
  entries: readonly HarnessTelemetry[],
  line: string,
  since: number,
  usage: UsageEvent[],
): void {
  for (const event of usageOfLine(entries, parseLine(line))) {
    if (event.time >= since) usage.push(event);
  }
}

export function logReader(
  entries: readonly HarnessTelemetry[],
  since: number,
  prompts: PromptLine[],
  usage: UsageEvent[],
): (line: string) => void {
  return (line) => {
    addLogLine(entries, line, since, prompts, usage);
  };
}

export function traceReader(
  entries: readonly HarnessTelemetry[],
  since: number,
  usage: UsageEvent[],
): (line: string) => void {
  return (line) => {
    addTraceLine(entries, line, since, usage);
  };
}
