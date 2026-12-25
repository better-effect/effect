import { resolve } from 'node:path';
import { causeOf, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import { writeAtomic } from './atomic-write.ts';
import { idempotentCalls, retryCalls } from './idempotent-marks.ts';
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

export const readMarks = (
  cwd: string,
  before: ReadonlyMap<string, string>,
  changed: ReadonlySet<string>,
  ports: Ports,
): Op<readonly IdempotentMark[]> =>
  op('readMarks')(async (ctx): Promise<readonly IdempotentMark[]> => {
    const marks: IdempotentMark[] = [];
    for (const file of [...changed].toSorted()) {
      const text = await ctx.use(textOrEmpty(resolve(cwd, file), ports));
      const calls = idempotentCalls(text);
      if (calls.length === 0) continue;
      const after = retryCalls(text);
      const olds = retryCalls(before.get(file) ?? '');
      const paired = after.length === olds.length;
      const wrapped = after.flatMap((retry, index) =>
        retry.marked ? [olds[index]?.text ?? ''] : [],
      );
      for (const [index, call] of calls.entries()) {
        marks.push({
          file,
          line: call.line,
          op: call.op,
          oldRetry: paired && wrapped.length === calls.length ? (wrapped[index] ?? '') : '',
        });
      }
    }
    return marks;
  });
