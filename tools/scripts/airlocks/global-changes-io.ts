import { execFileSync } from 'node:child_process';
import type { ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { airlockSync } from '@better-effect/core';
import type { SyncResult } from '@better-effect/core';

export function execProbe<E>(
  file: string,
  args: readonly string[],
  options: ExecFileSyncOptionsWithStringEncoding,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<string, E> {
  return airlockSync(() => execFileSync(file, [...args], options), toFailure);
}

export function readJsonFile<E>(
  file: string,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<unknown, E> {
  return airlockSync((): unknown => JSON.parse(readFileSync(file, 'utf8')), toFailure);
}

export function parseJsonText<E>(
  text: string,
  toFailure: (thrown: unknown) => E | undefined,
): SyncResult<unknown, E> {
  return airlockSync((): unknown => JSON.parse(text), toFailure);
}
