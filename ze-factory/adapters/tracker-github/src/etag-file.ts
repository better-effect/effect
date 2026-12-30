import { isArray, isRecord } from '@better-effect/kernel/guards';
import { makeDirectory, movePath, parseJson, readText, writeFile } from '@better-effect/tools-io';
import path from 'node:path';
import { etagMemory } from './etag-memory.ts';
import type { EtagMemory, Kept } from './etag-memory.ts';

export const ETAG_FILE_VERSION = 1;
export const BODY_LIMIT = 262_144;
const SECRET_WORDS: Readonly<RegExp> = Object.freeze(
  /authorization|token|bearer|secret|password/iu,
);

export type KeptEntry = readonly [string, Kept];

export interface EtagStore {
  readonly memory: EtagMemory;
  readonly flush: () => boolean;
}

export interface EtagStoreInput {
  readonly file: string;
  readonly entries: number;
  readonly saveEveryMs: number;
  readonly now: () => number;
}

function storable(key: string, kept: Kept): boolean {
  return !SECRET_WORDS.test(key) && !SECRET_WORDS.test(kept.etag) && kept.body.length <= BODY_LIMIT;
}

function entryOf(row: unknown): KeptEntry | undefined {
  if (!isArray(row) || row.length !== 3) return undefined;
  const [key, etag, body] = row;
  if (typeof key !== 'string' || typeof etag !== 'string' || typeof body !== 'string') {
    return undefined;
  }
  const kept = { etag, body };
  return storable(key, kept) ? [key, kept] : undefined;
}

export function loadEtags(file: string, entries: number): readonly KeptEntry[] {
  const text = readText(file);
  const parsed = text.kind === 'ok' ? parseJson(text.value) : undefined;
  const root = parsed?.kind === 'ok' ? parsed.value : undefined;
  if (!isRecord(root) || root['version'] !== ETAG_FILE_VERSION) return [];
  const rows = root['entries'];
  if (!isArray(rows)) return [];
  return rows
    .flatMap((row) => {
      const entry = entryOf(row);
      return entry === undefined ? [] : [entry];
    })
    .slice(-Math.max(entries, 0));
}

export function etagText(list: readonly KeptEntry[], entries: number): string {
  const rows = list
    .filter(([key, kept]) => storable(key, kept))
    .slice(-Math.max(entries, 0))
    .map(([key, kept]) => [key, kept.etag, kept.body]);
  return JSON.stringify({ version: ETAG_FILE_VERSION, entries: rows });
}

export function saveEtags(file: string, list: readonly KeptEntry[], entries: number): boolean {
  if (makeDirectory(path.dirname(file)).kind !== 'ok') return false;
  const temp = `${file}.tmp`;
  if (writeFile(temp, etagText(list, entries)).kind !== 'ok') return false;
  return movePath(temp, file).kind === 'ok';
}

export function etagStore(input: EtagStoreInput): EtagStore {
  const inner = etagMemory(input.entries, loadEtags(input.file, input.entries));
  let dirty = false;
  let savedAt = input.now();
  const flush = (): boolean => {
    if (!dirty) return true;
    dirty = false;
    savedAt = input.now();
    return saveEtags(input.file, inner.entries(), input.entries);
  };
  const touched = (): void => {
    dirty = true;
    if (input.now() - savedAt >= input.saveEveryMs) flush();
  };
  return {
    memory: {
      ...inner,
      keep: (key, kept) => {
        inner.keep(key, kept);
        touched();
      },
      forget: (key) => {
        inner.forget(key);
        touched();
      },
      dropItem: (item) => {
        const gone = inner.dropItem(item);
        if (gone > 0) touched();
        return gone;
      },
    },
    flush,
  };
}
