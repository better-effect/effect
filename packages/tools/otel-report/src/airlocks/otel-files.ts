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
