import { readJsonFile } from '@better-effect/tools-io';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { err, ok, settleSync } from '@better-effect/kernel';
import type { Err, Ok } from '@better-effect/kernel';
import { errorMessage, isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { CleanRoomError, CleanRoomUsageError } from './errors.ts';

export interface Options {
  readonly paths: readonly string[];
  readonly skips: readonly string[];
  readonly upstream: string;
  readonly size: string;
}

export interface Size {
  readonly minTokens: number;
  readonly minLines: number;
}

function refused(message: string): Err<CleanRoomUsageError> {
  return err(new CleanRoomUsageError({ message }));
}

export function optionsOf(args: readonly string[]): Ok<Options> | Err<CleanRoomUsageError> {
  const parsed = settleSync(() =>
    parseArgs({
      args,
      allowPositionals: true,
      options: {
        upstream: { type: 'string' },
        size: { type: 'string' },
        root: { type: 'string', multiple: true, default: [] },
        skip: { type: 'string', multiple: true, default: [] },
      },
    }),
  );
  if (parsed.kind !== 'ok') return refused(errorMessage(parsed.defect));
  const { upstream, size, root, skip } = parsed.value.values;
  const paths = [...parsed.value.positionals, ...root];
  if (upstream === undefined) return refused('missing option: --upstream');
  if (size === undefined) return refused('missing option: --size');
  if (paths.length === 0) return refused('missing roots: name each folder to scan');
  return ok({ paths, skips: skip, upstream, size });
}

function badSize(message: string): Err<CleanRoomError> {
  return err(new CleanRoomError({ message }));
}

export function loadSize(file: string, cwd: string): Ok<Size> | Err<CleanRoomError> {
  const name = path.basename(file);
  const data = readJsonFile(path.resolve(cwd, file));
  if (data.kind !== 'ok') return badSize(`${name}: ${outcomeMessage(data)}`);
  if (!isRecord(data.value)) return badSize(`${name}: expected an object`);
  const { minTokens, minLines } = data.value;
  if (typeof minTokens !== 'number' || typeof minLines !== 'number') {
    return badSize(`${name}: needs numbers minTokens and minLines`);
  }
  return ok({ minTokens, minLines });
}
