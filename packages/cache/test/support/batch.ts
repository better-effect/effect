import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import type { BatchLoader } from '../../src/index.ts';

export const MISSING = new Error('missing');

interface Recording {
  readonly seen: (readonly number[])[];
  readonly load: BatchLoader<number, string, Error>;
}

export const textOf = (key: number): string => `v${String(key)}`;

export function answerOf(key: number): Result<string, Error> {
  return key < 0 ? err(MISSING) : ok(textOf(key));
}

export const okFor = (key: number): Result<string, Error> => ({ kind: 'ok', value: textOf(key) });

export function recording(): Recording {
  const seen: (readonly number[])[] = [];
  const load: BatchLoader<number, string, Error> = async (keys) => {
    seen.push(keys);
    return await Promise.resolve(keys.map((key) => answerOf(key)));
  };
  return { seen, load };
}
