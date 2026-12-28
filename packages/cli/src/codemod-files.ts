import { resolve } from 'node:path';
import { causeOf, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import { writeAtomic } from './atomic-write.ts';
import { addedIdempotentCalls, idempotentCalls } from './idempotent-marks.ts';
import type { Ports } from './ports.ts';
import { formatFiles, mergeImports } from './tidy.ts';
import type { FormatOutcome } from './tidy.ts';
import type { IdempotentMark } from './types.ts';

export const tidyChanged = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
  fail: (file: string, cause: unknown) => void,
): Op<FormatOutcome> =>
  op('tidyChanged')(async (ctx): Promise<FormatOutcome> => {
    const tidied: string[] = [];
    for (const file of files) {
      const merge = await attempt(async () => {
        const current = await ports.fs.readText(resolve(cwd, file));
        const merged = mergeImports(current);
        if (merged !== current) await ctx.use(writeAtomic(ports, resolve(cwd, file), merged));
      });
      if (merge.kind === 'ok') tidied.push(file);
      else fail(file, causeOf(merge));
    }
    return ctx.use(formatFiles(cwd, tidied, ports));
  });

export const textOrEmpty = (path: string, ports: Ports): Op<string> =>
  op('textOrEmpty')(async (): Promise<string> => {
    const read = await attempt(async () => ports.fs.readText(path));
    return read.kind === 'ok' ? read.value : '';
  });

interface SourceRun {
  readonly cwd: string;
  readonly ports: Ports;
}

interface ChangedRun extends SourceRun {
  readonly changed: ReadonlySet<string>;
}

type Fail = (file: string, cause: unknown) => void;

export const readSources = (
  run: SourceRun,
  files: readonly string[],
  fail: Fail,
): Op<ReadonlyMap<string, string>> =>
  op('readSources')(async (): Promise<ReadonlyMap<string, string>> => {
    const texts = new Map<string, string>();
    for (const file of files) {
      const read = await attempt(async () => run.ports.fs.readText(resolve(run.cwd, file)));
      if (read.kind !== 'ok') fail(file, causeOf(read));
      texts.set(file, read.kind === 'ok' ? read.value : '');
    }
    return texts;
  });

export function callsBefore(
  texts: ReadonlyMap<string, string>,
  unread: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, number> {
  const read = [...texts].filter(([file]) => !unread.has(file));
  return new Map(read.map(([file, text]) => [file, idempotentCalls(text).length]));
}

export const readMarks = (
  run: ChangedRun,
  before: ReadonlyMap<string, string>,
  fail: Fail,
): Op<readonly IdempotentMark[]> =>
  op('readMarks')(async (): Promise<readonly IdempotentMark[]> => {
    const marks: IdempotentMark[] = [];
    for (const file of [...run.changed].toSorted()) {
      const read = await attempt(async () => run.ports.fs.readText(resolve(run.cwd, file)));
      if (read.kind !== 'ok') {
        fail(file, causeOf(read));
        continue;
      }
      for (const call of addedIdempotentCalls(before.get(file) ?? '', read.value)) {
        marks.push({ file, ...call });
      }
    }
    return marks;
  });
