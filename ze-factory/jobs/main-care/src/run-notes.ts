import { isArray, isBoolean, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import type { FailedKind, NotedKey } from './failed-run.ts';

export interface RunNote {
  readonly id: number;
  readonly keys: readonly NotedKey[];
  readonly outside: boolean;
}

const VERSION = 1;
const KINDS: readonly FailedKind[] = Object.freeze(['test', 'gate', 'step']);

function keyOf(value: unknown): NotedKey | undefined {
  if (!isRecord(value)) return undefined;
  const { key, task, id } = value;
  const kind = KINDS.find((each) => each === value['kind']);
  if (!isString(key) || !isString(task) || kind === undefined) return undefined;
  return { key, kind, task, id: isString(id) ? id : undefined };
}

function noteOf(value: unknown): RunNote | undefined {
  if (!isRecord(value)) return undefined;
  const { id, keys, outside } = value;
  if (!isNumber(id) || !isBoolean(outside) || !isArray(keys)) return undefined;
  const read = keys.map(keyOf).filter((key) => key !== undefined);
  return read.length === keys.length ? { id, keys: read, outside } : undefined;
}

export function notesOf(value: unknown): ReadonlyMap<number, RunNote> {
  if (!isRecord(value) || value['version'] !== VERSION || !isArray(value['notes'])) {
    return new Map();
  }
  const read = value['notes'].map(noteOf).filter((note) => note !== undefined);
  return new Map(read.map((note) => [note.id, note]));
}

export function storedNotes(notes: ReadonlyMap<number, RunNote>): object {
  return { version: VERSION, notes: [...notes.values()] };
}
