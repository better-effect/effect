import { sessionEventOf } from './events.ts';
import type { PromptLine } from './lean-model.ts';
import type { SessionEvent } from './model.ts';
import { logRecordsOf } from './otlp.ts';
import { parseLine } from './parse-line.ts';
import { CLAUDE_REQUEST, CODEX_COMPLETED, usageOfLine, usageOfRecord } from './usage.ts';
import type { UsageEvent } from './usage.ts';

export const PROMPT_MARK = 'user_prompt';
export const LOG_MARKS: readonly string[] = Object.freeze([
  PROMPT_MARK,
  CLAUDE_REQUEST,
  CODEX_COMPLETED,
]);

function promptOf(event: SessionEvent | undefined): PromptLine | undefined {
  if (event?.kind !== 'prompt') return undefined;
  return {
    harness: event.key.harness,
    sessionID: event.key.sessionID,
    time: event.time,
    text: event.text,
  };
}

function addLogLine(line: string, since: number, prompts: PromptLine[], usage: UsageEvent[]): void {
  if (line === '') return;
  for (const record of logRecordsOf(parseLine(line))) {
    if (record.time < since) continue;
    const used = usageOfRecord(record);
    if (used !== undefined) usage.push(used);
    const prompt = promptOf(sessionEventOf(record));
    if (prompt !== undefined) prompts.push(prompt);
  }
}

function addTraceLine(line: string, since: number, usage: UsageEvent[]): void {
  for (const event of usageOfLine(parseLine(line))) {
    if (event.time >= since) usage.push(event);
  }
}

export function logReader(
  since: number,
  prompts: PromptLine[],
  usage: UsageEvent[],
): (line: string) => void {
  return (line) => {
    addLogLine(line, since, prompts, usage);
  };
}

export function traceReader(since: number, usage: UsageEvent[]): (line: string) => void {
  return (line) => {
    addTraceLine(line, since, usage);
  };
}
