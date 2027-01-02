import { isArray, isBoolean, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import type { FailedKind, NotedKey } from './failed-run.ts';

export interface RunNote {
  readonly rules?: readonly string[];
  readonly id: number;
  readonly keys: readonly NotedKey[];
  readonly outside: boolean;
}

const VERSION = 3;
const KINDS: readonly FailedKind[] = Object.freeze(['test', 'gate', 'step']);

function keyOf(value: unknown): NotedKey | undefined {
  if (!isRecord(value)) return undefined;
  const { key, task, id, spec } = value;
  const kind = KINDS.find((each) => each === value['kind']);
  if (!isString(key) || !isString(task) || kind === undefined) return undefined;
  return {
    key,
    kind,
    task,
    id: isString(id) ? id : undefined,
    spec: isString(spec) ? spec : undefined,
  };
}

function noteOf(value: unknown): RunNote | undefined {
  if (!isRecord(value)) return undefined;
  const { id, keys, outside } = value;
  if (!isNumber(id) || !isBoolean(outside) || !isArray(keys)) return undefined;
  const rules = isArray(value['rules']) ? value['rules'].filter(isString) : [];
  const read = keys.map(keyOf).filter((key) => key !== undefined);
  return read.length === keys.length ? { id, keys: read, outside, rules } : undefined;
}

export function notesOf(value: unknown): ReadonlyMap<number, RunNote> {
  if (!isRecord(value) || value['version'] !== VERSION || !isArray(value['notes'])) {
    return new Map();
  }
  const read = value['notes'].map(noteOf).filter((note) => note !== undefined);
  return new Map(read.map((note) => [note.id, note]));
}

export function missedOf(value: unknown): ReadonlySet<number> {
  if (!isRecord(value) || !isArray(value['missed'])) return new Set();
  return new Set(value['missed'].filter(isNumber));
}

export function retriesOf(value: unknown): readonly string[] {
  if (!isRecord(value) || !isArray(value['retries'])) return [];
  return value['retries'].filter(isString);
}
export function storedNotes(
  notes: ReadonlyMap<number, RunNote>,
  missed: ReadonlySet<number>,
  retries: readonly string[] = [],
): object {
  return { version: VERSION, notes: [...notes.values()], missed: [...missed], retries };
}
