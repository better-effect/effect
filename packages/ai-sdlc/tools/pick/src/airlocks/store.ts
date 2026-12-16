import { mkdirSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import { errorCode, isRecord } from '@better-effect/kernel/guards';
import {
  git,
  makeDirectory,
  parseJson,
  readText,
  removePath,
  writeFile,
} from '@better-effect/tools-io';
import type { Store, StoredValue } from '../cache.ts';

export const CACHE_FOLDER_NAME = 'pick-cache';
export const EXISTS_CODE = 'EEXIST';
export const LOCK_SUFFIX = '.lock';
export const LOCK_TIME_FILE = 'at';
export const JSON_SUFFIX = '.json';

export function cacheFile(folder: string, key: string): string {
  return path.join(folder, `${encodeURIComponent(key)}${JSON_SUFFIX}`);
}

function lockFolder(folder: string, key: string): string {
  return path.join(folder, `${encodeURIComponent(key)}${LOCK_SUFFIX}`);
}

function storedOf(text: string): StoredValue | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { value, writtenAt } = parsed.value;
  return typeof value === 'string' && typeof writtenAt === 'number'
    ? { value, writtenAt }
    : undefined;
}

function moveFile(from: string, to: string): boolean {
  return (
    airlockSync(
      () => {
        renameSync(from, to);
      },
      () => undefined,
    ).kind === 'ok'
  );
}

function createFolder(folder: string): 'created' | 'exists' | 'failed' {
  const made = airlockSync(
    () => {
      mkdirSync(folder);
    },
    (thrown) => errorCode(thrown) ?? '',
  );
  if (made.kind === 'ok') return 'created';
  return made.kind === 'failure' && made.error === EXISTS_CODE ? 'exists' : 'failed';
}

export function fileStore(folder: string): Store {
  return {
    read: (key) => {
      const text = readText(cacheFile(folder, key));
      return text.kind === 'ok' ? storedOf(text.value) : undefined;
    },
    write: (key, value, writtenAt) => {
      if (makeDirectory(folder).kind !== 'ok') return;
      const target = cacheFile(folder, key);
      const temporary = `${target}.tmp-${String(process.pid)}`;
      if (writeFile(temporary, JSON.stringify({ value, writtenAt })).kind !== 'ok') return;
      if (!moveFile(temporary, target)) removePath(temporary);
    },
    lock: (key, at) => {
      if (makeDirectory(folder).kind !== 'ok') return true;
      const lock = lockFolder(folder, key);
      const made = createFolder(lock);
      if (made === 'exists') return false;
      if (made === 'created') writeFile(path.join(lock, LOCK_TIME_FILE), String(at));
      return true;
    },
    lockedAt: (key) => {
      const text = readText(path.join(lockFolder(folder, key), LOCK_TIME_FILE));
      if (text.kind !== 'ok') return undefined;
      const at = Number(text.value);
      return Number.isFinite(at) ? at : undefined;
    },
    unlock: (key) => {
      removePath(lockFolder(folder, key), true);
    },
  };
}

export function cacheFolder(): string {
  const common = git(process.cwd(), ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const root = common.kind === 'ok' ? common.value.toString('utf8').trim() : '';
  return path.join(root === '' ? tmpdir() : root, CACHE_FOLDER_NAME);
}
