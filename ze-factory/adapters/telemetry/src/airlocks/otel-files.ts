import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import { marksIn, NEWLINE } from '../marked-lines.ts';

export const CHUNK_SIZE = 1_048_576;
export const LOG_FILE = Object.freeze(/^logs.*\.jsonl$/u);
export const TRACE_FILE = Object.freeze(/^traces.*\.jsonl$/u);

function changedSince(
  directory: string,
  since: number,
  pattern: RegExp,
): SyncResult<readonly string[], OtelReportError> {
  return airlockSync(
    () =>
      readdirSync(directory)
        .filter((name) => pattern.test(name))
        .map((name) => join(directory, name))
        .filter((file) => statSync(file).mtimeMs >= since)
        .toSorted((first, second) => statSync(first).mtimeMs - statSync(second).mtimeMs),
    failureOf,
  );
}

export function logFilesSince(
  directory: string,
  since: number,
): SyncResult<readonly string[], OtelReportError> {
  return changedSince(directory, since, LOG_FILE);
}

export function traceFilesSince(
  directory: string,
  since: number,
): SyncResult<readonly string[], OtelReportError> {
  return changedSince(directory, since, TRACE_FILE);
}

export function readMarkedLines(
  file: string,
  marks: readonly string[],
  onLine: (line: string) => void,
): SyncResult<undefined, OtelReportError> {
  return airlockSync(() => {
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
    return undefined;
  }, failureOf);
}

export function readLines(
  file: string,
  onLine: (line: string) => void,
): SyncResult<undefined, OtelReportError> {
  return airlockSync(() => {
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
    return undefined;
  }, failureOf);
}
