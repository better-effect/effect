import { NamedError, causeOf, op, panic, settle, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import {
  isArray,
  isNonNegativeSafeInteger,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import type { Fs } from '../ports.ts';

export interface Creator {
  readonly createText: NonNullable<Fs['createText']>;
  readonly createDir: NonNullable<Fs['createDir']>;
}

class UnreadableListError extends NamedError('UnreadableListError')<{
  readonly message: string;
}> {}

export function creatorOf(fs: Fs): Creator | undefined {
  const { createText, createDir } = fs;
  if (createText === undefined || createDir === undefined) return undefined;
  if (typeof createText !== 'function') {
    return panic(new TypeError('createText must be a function'));
  }
  if (typeof createDir !== 'function') {
    return panic(new TypeError('createDir must be a function'));
  }
  return {
    createText: async (path, content) => createText.call(fs, path, content),
    createDir: async (path) => createDir.call(fs, path),
  };
}

function textsIn(listed: unknown): readonly string[] | undefined {
  if (!isArray(listed)) return undefined;
  const { length } = listed;
  if (!isNonNegativeSafeInteger(length)) return undefined;
  const names: string[] = [];
  for (let index = 0; index < length; index += 1) {
    const name = listed[index];
    if (!isString(name)) return undefined;
    names.push(name);
  }
  return names;
}

function checkedNames(folder: string, listed: unknown): readonly string[] {
  const names = textsIn(listed);
  if (names !== undefined) return names;
  return panic(new UnreadableListError({ message: `could not read the names in ${folder}` }));
}

export const namesIn = (folder: string, fs: Fs): Op<readonly string[]> =>
  op('namesIn')(async (): Promise<readonly string[]> =>
    checkedNames(folder, await fs.list(folder)),
  );

const UNAVAILABLE = Object.freeze(['ENOENT', 'ENOTDIR', 'ELOOP']);
const TAKEN = Object.freeze(['EEXIST']);

function requireFailureCode(cause: unknown, allowed: readonly string[]): void {
  const read = settleSync(() =>
    cause instanceof Error ? propertyOf(cause, 'code', isString) : undefined,
  );
  if (read.kind === 'ok' && read.value !== undefined && allowed.includes(read.value)) return;
  return panic(cause);
}

export const candidateExists = (at: string, fs: Fs): Op<boolean> =>
  op('candidateExists')(async (ctx): Promise<boolean> => {
    const { exists } = fs;
    const found = await ctx.use(settle(op('probeCandidate')(async () => exists.call(fs, at))));
    if (found.kind === 'aborted') return panic(found.reason);
    if (found.kind === 'ok') return found.value;
    requireFailureCode(causeOf(found), UNAVAILABLE);
    return false;
  });

export const folderNames = (at: string, fs: Fs): Op<readonly string[] | undefined> =>
  op('folderNames')(async (ctx): Promise<readonly string[] | undefined> => {
    const { list } = fs;
    const listed = await ctx.use(settle(op('listFolderNames')(async () => list.call(fs, at))));
    if (listed.kind === 'aborted') return panic(listed.reason);
    if (listed.kind === 'ok') return checkedNames(at, listed.value);
    requireFailureCode(causeOf(listed), UNAVAILABLE);
    return undefined;
  });

export const createFile = (at: string, text: string, creator: Creator): Op<boolean> =>
  op('createFile')(async (ctx): Promise<boolean> => {
    const made = await ctx.use(settle(op('createEntry')(async () => creator.createText(at, text))));
    if (made.kind === 'aborted') return panic(made.reason);
    if (made.kind === 'ok') return true;
    requireFailureCode(causeOf(made), TAKEN);
    return false;
  });
