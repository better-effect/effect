import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { OtelReportError } from '../errors.ts';

export const CHUNK_SIZE = 1_048_576;
export const LOG_FILE = Object.freeze(/^logs.*\.jsonl$/u);
export const TRACE_FILE = Object.freeze(/^traces.*\.jsonl$/u);

function failureOf(thrown: unknown): OtelReportError {
  return new OtelReportError({ message: errorMessage(thrown), cause: thrown });
}

function changedSince(directory: string, since: number, pattern: RegExp): readonly string[] {
  return readdirSync(directory)
    .filter((name) => pattern.test(name))
    .map((name) => join(directory, name))
    .filter((file) => statSync(file).mtimeMs >= since)
    .toSorted((first, second) => statSync(first).mtimeMs - statSync(second).mtimeMs);
}

export function logFilesSince(
  directory: string,
  since: number,
): SyncResult<readonly string[], OtelReportError> {
  return airlockSync(() => changedSince(directory, since, LOG_FILE), failureOf);
}

export function traceFilesSince(
  directory: string,
  since: number,
): SyncResult<readonly string[], OtelReportError> {
  return airlockSync(() => changedSince(directory, since, TRACE_FILE), failureOf);
}

function eachLine(file: string, onLine: (line: string) => void): void {
  const descriptor = openSync(file, 'r');
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.alloc(CHUNK_SIZE);
  let rest = '';
  try {
    for (;;) {
      const count = readSync(descriptor, buffer, 0, CHUNK_SIZE, null);
      if (count === 0) break;
      const lines = (rest + decoder.write(buffer.subarray(0, count))).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) onLine(line);
    }
    if (rest !== '') onLine(rest);
  } finally {
    closeSync(descriptor);
  }
}

const NEWLINE = 10;

function earliest(found: number, at: number): number {
  return at !== -1 && (found === -1 || at < found) ? at : found;
}

function marksIn(body: Buffer, marks: readonly Buffer[], onLine: (line: string) => void): void {
  const next = marks.map((mark) => body.indexOf(mark));
  let position = 0;
  for (;;) {
    let found = -1;
    for (const [index, mark] of marks.entries()) {
      const at = next[index] ?? -1;
      next[index] = at !== -1 && at < position ? body.indexOf(mark, position) : at;
      found = earliest(found, next[index] ?? -1);
    }
    if (found === -1) return;
    const start = body.lastIndexOf(NEWLINE, found) + 1;
    const stop = body.indexOf(NEWLINE, found);
    onLine(body.toString('utf8', start, stop === -1 ? body.length : stop));
    if (stop === -1) return;
    position = stop + 1;
  }
}

function eachMarkedLine(
  file: string,
  marks: readonly string[],
  onLine: (line: string) => void,
): void {
  const descriptor = openSync(file, 'r');
  const needles = marks.map((mark) => Buffer.from(mark, 'utf8'));
  const buffer = Buffer.alloc(CHUNK_SIZE);
  let rest = Buffer.alloc(0);
  try {
    for (;;) {
      const count = readSync(descriptor, buffer, 0, CHUNK_SIZE, null);
      if (count === 0) break;
      const data = Buffer.concat([rest, buffer.subarray(0, count)]);
      const cut = data.lastIndexOf(NEWLINE) + 1;
      marksIn(data.subarray(0, cut), needles, onLine);
      rest = Buffer.from(data.subarray(cut));
    }
    marksIn(rest, needles, onLine);
  } finally {
    closeSync(descriptor);
  }
}

export function readMarkedLines(
  file: string,
  marks: readonly string[],
  onLine: (line: string) => void,
): SyncResult<undefined, OtelReportError> {
  return airlockSync(() => {
    eachMarkedLine(file, marks, onLine);
    return undefined;
  }, failureOf);
}

export function readLines(
  file: string,
  onLine: (line: string) => void,
): SyncResult<undefined, OtelReportError> {
  return airlockSync(() => {
    eachLine(file, onLine);
    return undefined;
  }, failureOf);
}

export function parseLine(line: string): unknown {
  const parsed = airlockSync((): unknown => JSON.parse(line), failureOf);
  return parsed.kind === 'ok' ? parsed.value : undefined;
}
