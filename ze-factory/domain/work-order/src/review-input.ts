import { findingsOf } from '@better-effect/zf-process-rules';
import type { Finding, FindingHistory } from '@better-effect/zf-process-rules';
import type { ItemSnapshot, WorkState } from '@better-effect/zf-model';
import { INPUT_FILE_LIMIT } from './input-bounds.ts';
import { byteLength } from './input-cut.ts';

function linesOf(record: Finding): string[] {
  const { id, status, severity, stage, events } = record;
  return [
    `## ${id} · ${stage} · ${severity} · ${status}`,
    ...events.map(
      (event) => `- ${event.actor} @ ${event.revision} · ${event.url}\n  ${event.line}`,
    ),
  ];
}

function pieces(line: string): string[] {
  const text = `${line}\n`;
  if (byteLength(text) <= INPUT_FILE_LIMIT) return [text];
  const parts: string[] = [];
  let part = '';
  let size = 0;
  for (const char of text) {
    const bytes = byteLength(char);
    if (size + bytes > INPUT_FILE_LIMIT) {
      parts.push(part);
      part = '';
      size = 0;
    }
    part += char;
    size += bytes;
  }
  return [...parts, part];
}

function pages(lines: readonly string[]): string[] {
  const output: string[] = [];
  let text = '';
  let size = 0;
  for (const part of lines.flatMap(pieces)) {
    const bytes = byteLength(part);
    if (size + bytes > INPUT_FILE_LIMIT) {
      output.push(text);
      text = '';
      size = 0;
    }
    text += part;
    size += bytes;
  }
  if (text !== '') output.push(text);
  return output;
}

function historyLines(history: FindingHistory, review: boolean): string[] {
  const { minorPass, legacy, gaps, records } = history;
  const rows = review
    ? records
    : records.filter(
        (record) =>
          !['resolved', 'dismissed', 'linked', 'duplicate', 'advisory'].includes(record.status),
      );
  const lines = rows.flatMap(linesOf);
  if (minorPass !== undefined) lines.unshift(`Minor repair pass recorded at ${minorPass}`);
  for (const url of new Set(gaps))
    lines.push(`Incomplete finding history. Reconcile before verification · ${url}`);
  if (review) for (const url of legacy) lines.push(`Earlier verdict to verify · ${url}`);
  return lines;
}

export function reviewInputs(snapshot: ItemSnapshot, state: WorkState): string[] {
  const review = state.endsWith('-review');
  if (!review && !['plan', 'red', 'green', 'merge'].includes(state)) return [];
  return pages(historyLines(findingsOf(snapshot), review));
}
