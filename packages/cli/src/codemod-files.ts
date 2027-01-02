import { resolve } from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { writeAtomic } from './atomic-write.ts';
import { missingOptionCounts } from './explicit-options.ts';
import { addedIdempotentCalls, idempotentCalls } from './idempotent-marks.ts';
import type { Ports } from './ports.ts';
import { readOrEmpty, textReadOf } from './project.ts';
import type { MissingOptionCounts } from './report-model.ts';
import { formatFiles, mergeImports } from './tidy.ts';
import type { CodemodFormat, CodemodResult } from './codemod.ts';
import type { FormatOutcome } from './tidy.ts';
import type { IdempotentMark } from './types.ts';

export const tidyChanged = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
  format: CodemodFormat,
  fail: (file: string, cause: unknown) => void,
): Op<FormatOutcome> =>
  op('tidyChanged')(async (ctx): Promise<FormatOutcome> => {
    const tidied: string[] = [];
    for (const file of files) {
      const merge = await ctx.use(
        settle(
          op('mergeFileImports')(async (inner) => {
            const current = await ports.fs.readText(resolve(cwd, file));
            const merged = mergeImports(current);
            if (merged !== current) await inner.use(writeAtomic(ports, resolve(cwd, file), merged));
          }),
        ),
      );
      if (merge.kind === 'aborted') return panic(merge.reason);
      if (merge.kind === 'ok') tidied.push(file);
      else fail(file, causeOf(merge));
    }
    if (format === 'none') return { formatter: 'none' };
    return ctx.use(formatFiles(cwd, tidied, ports));
  });

export const textOrEmpty = (path: string, ports: Ports): Op<string> => readOrEmpty(ports, path);

interface SourceRun {
  readonly cwd: string;
  readonly ports: Ports;
}

interface ChangedRun extends SourceRun {
  readonly changed: ReadonlySet<string>;
}

type Fail = (file: string, cause: unknown) => void;

const readOrFail = (run: SourceRun, file: string, fail: Fail): Op<string | undefined> =>
  op('readOrFail')(async (ctx): Promise<string | undefined> => {
    const { text, cause } = await ctx.use(textReadOf(run.ports, resolve(run.cwd, file)));
    if (text === undefined) fail(file, cause);
    return text;
  });

export const readSources = (
  run: SourceRun,
  files: readonly string[],
  fail: Fail,
): Op<ReadonlyMap<string, string>> =>
  op('readSources')(async (ctx): Promise<ReadonlyMap<string, string>> => {
    const texts = new Map<string, string>();
    for (const file of files) {
      texts.set(file, (await ctx.use(readOrFail(run, file, fail))) ?? '');
    }
    return texts;
  });

function callsBefore(
  texts: ReadonlyMap<string, string>,
  unread: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, number> {
  const read = [...texts].filter(([file]) => !unread.has(file));
  return new Map(read.map(([file, text]) => [file, idempotentCalls(text).length]));
}

function missingOptionsBefore(
  texts: ReadonlyMap<string, string>,
  unread: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, MissingOptionCounts> {
  const read = [...texts].filter(([file]) => !unread.has(file));
  return new Map(
    read.flatMap(([file, text]) => {
      const counts = missingOptionCounts(text);
      return counts === undefined ? [] : [[file, counts] as const];
    }),
  );
}

const meterCalls = (text: string): number => text.split('.getMeter(').length - 1;

export function textFacts(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  unread: ReadonlyMap<string, unknown>,
): Pick<CodemodResult, 'idempotentCallsBefore' | 'missingOptionsBefore' | 'hasNewMeters'> {
  const hasNewMeters = [...after].some(
    ([file, text]) => meterCalls(text) > meterCalls(before.get(file) ?? ''),
  );
  return {
    idempotentCallsBefore: callsBefore(before, unread),
    missingOptionsBefore: missingOptionsBefore(before, unread),
    ...(hasNewMeters ? { hasNewMeters } : {}),
  };
}

export const readMarks = (
  run: ChangedRun,
  before: ReadonlyMap<string, string>,
  fail: Fail,
): Op<readonly IdempotentMark[]> =>
  op('readMarks')(async (ctx): Promise<readonly IdempotentMark[]> => {
    const marks: IdempotentMark[] = [];
    for (const file of [...run.changed].toSorted()) {
      const text = await ctx.use(readOrFail(run, file, fail));
      if (text === undefined) continue;
      for (const call of addedIdempotentCalls(before.get(file) ?? '', text)) {
        marks.push({ file, ...call });
      }
    }
    return marks;
  });
