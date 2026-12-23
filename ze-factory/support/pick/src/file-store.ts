import { tmpdir } from 'node:os';
import path from 'node:path';
import { isRecord } from '@better-effect/kernel/guards';
import {
  createDirectory,
  git,
  listEntries,
  movePath,
  makeDirectory,
  parseJson,
  readText,
  removePath,
  writeFile,
} from '@better-effect/tools-io';
import type { Store, StoredValue } from './cache.ts';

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

function folderState(folder: string): 'created' | 'exists' | 'failed' {
  const made = createDirectory(folder);
  if (made.kind === 'ok') return 'created';
  return made.kind === 'failure' && made.error.code === EXISTS_CODE ? 'exists' : 'failed';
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
      if (movePath(temporary, target).kind !== 'ok') removePath(temporary);
    },
    lock: (key, at) => {
      if (makeDirectory(folder).kind !== 'ok') return true;
      const lock = lockFolder(folder, key);
      const made = folderState(lock);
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
    forget: (prefix) => {
      const listed = listEntries(folder);
      if (listed.kind !== 'ok') return;
      const start = encodeURIComponent(prefix);
      for (const entry of listed.value) {
        if (
          entry.kind === 'file' &&
          entry.name.startsWith(start) &&
          entry.name.endsWith(JSON_SUFFIX)
        )
          removePath(path.join(folder, entry.name));
      }
    },
  };
}

export function cacheFolder(): string {
  const common = git(process.cwd(), ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const root = common.kind === 'ok' ? common.value.toString('utf8').trim() : '';
  return path.join(root === '' ? tmpdir() : root, CACHE_FOLDER_NAME);
}
