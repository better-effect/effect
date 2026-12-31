import process from 'node:process';
import type {
  KeyValueStore,
  MemoKey,
  MemoPersistOptions,
  StandardSchemaLike,
  StoredEntry,
} from '../../src/index.ts';
import { always, blow, loader, throwNow } from './ops.ts';
import type { Loader } from './ops.ts';

export function storeKey(namespace: string, key: MemoKey): string {
  return JSON.stringify([namespace, typeof key, String(key)]);
}

export type SetArgs = [key: string, value: StoredEntry, ttl?: number];

export interface RecordingStore {
  readonly map: Map<string, StoredEntry>;
  readonly store: KeyValueStore<StoredEntry>;
  readonly gets: string[];
  readonly sets: SetArgs[];
  readonly deletes: string[];
}

export function seedRaw(map: Map<string, StoredEntry>, key: string, raw: unknown): void {
  const wide: Map<string, unknown> = map;
  wide.set(key, raw);
}

export function recordingStore(map = new Map<string, StoredEntry>()): RecordingStore {
  const gets: string[] = [];
  const sets: SetArgs[] = [];
  const deletes: string[] = [];
  const store: KeyValueStore<StoredEntry> = {
    get: (key) => {
      gets.push(key);
      return map.get(key);
    },
    set: (...args: SetArgs) => {
      sets.push(args);
      map.set(args[0], args[1]);
    },
    delete: (key) => {
      deletes.push(key);
      return map.delete(key);
    },
  };
  return { map, store, gets, sets, deletes };
}

export interface Gates {
  readonly get?: Promise<void>;
  readonly set?: Promise<void>;
  readonly delete?: Promise<void>;
  readonly readFirst?: boolean;
}

export function gatedStore(gates: Gates, map = new Map<string, StoredEntry>()): RecordingStore {
  const gets: string[] = [];
  const sets: SetArgs[] = [];
  const deletes: string[] = [];
  const store: KeyValueStore<StoredEntry> = {
    get: async (key) => {
      gets.push(key);
      const before = map.get(key);
      await gates.get;
      return gates.readFirst === true ? before : map.get(key);
    },
    set: async (...args: SetArgs) => {
      sets.push(args);
      await gates.set;
      map.set(args[0], args[1]);
    },
    delete: async (key) => {
      deletes.push(key);
      await gates.delete;
      return map.delete(key);
    },
  };
  return { map, store, gets, sets, deletes };
}

export function asyncStore(map = new Map<string, StoredEntry>()): RecordingStore {
  return gatedStore({}, map);
}

export type FailingMode =
  | 'get-throws'
  | 'get-rejects'
  | 'set-throws'
  | 'set-rejects'
  | 'delete-throws'
  | 'delete-rejects';

export function failingStore(
  mode: FailingMode,
  map = new Map<string, StoredEntry>(),
): RecordingStore {
  const base = recordingStore(map);
  const store: KeyValueStore<StoredEntry> = {
    get: (key) => {
      const found = base.store.get(key);
      if (mode === 'get-throws') return throwNow(new Error('get failed'));
      if (mode === 'get-rejects') return Promise.reject(new Error('get failed'));
      return found;
    },
    set: (...args: SetArgs) => {
      if (mode !== 'set-throws' && mode !== 'set-rejects') return base.store.set(...args);
      base.sets.push(args);
      if (mode === 'set-throws') return throwNow(new Error('set failed'));
      return Promise.reject(new Error('set failed'));
    },
    delete: (key) => {
      if (mode !== 'delete-throws' && mode !== 'delete-rejects') return base.store.delete(key);
      base.deletes.push(key);
      if (mode === 'delete-throws') return throwNow(new Error('delete failed'));
      return Promise.reject(new Error('delete failed'));
    },
  };
  return { ...base, store };
}

function standard<T>(
  validate: StandardSchemaLike<T>['~standard']['validate'],
): StandardSchemaLike<T> {
  return { '~standard': { version: 1, vendor: 'test', validate } };
}

function checked<T>(
  value: T | undefined,
): { readonly value: T } | { readonly issues: readonly unknown[] } {
  return value === undefined ? { issues: ['wrong shape'] } : { value };
}

export function schemaOf<T>(check: (value: unknown) => T | undefined): StandardSchemaLike<T> {
  return standard((value) => checked(check(value)));
}

export function asyncSchemaOf<T>(check: (value: unknown) => T | undefined): StandardSchemaLike<T> {
  return standard(async (value) => await Promise.resolve(checked(check(value))));
}

export function throwingSchema(): StandardSchemaLike<never> {
  return standard<never>(() => throwNow(new Error('validate threw')));
}

export function rejectingSchema(): StandardSchemaLike<never> {
  return standard<never>(async () => await Promise.reject(new Error('validate rejected')));
}

export function issuesSchema(): StandardSchemaLike<never> {
  return standard<never>(() => ({ issues: ['refused'] }));
}

export const dateSchema: StandardSchemaLike<Date> = schemaOf((value) =>
  typeof value === 'string' ? new Date(value) : undefined,
);

export interface User {
  readonly id: string;
  readonly name: string;
}

export function asUser(value: unknown): User | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  if (!('id' in value && typeof value.id === 'string')) return undefined;
  if (!('name' in value && typeof value.name === 'string')) return undefined;
  return { id: value.id, name: value.name };
}

export const userSchema: StandardSchemaLike<User> = schemaOf(asUser);

export const ADA: User = { id: '1', name: 'Ada' };
export const GRACE: User = { id: '1', name: 'Grace' };
export const USER_KEY = storeKey('users', '1');

export function persistIn(recorded: RecordingStore): MemoPersistOptions<User, never> {
  return { store: recorded.store, namespace: 'users', value: userSchema };
}

export function mustNotLoad<E = never>(): Loader<string, User, E> {
  return loader<string, User, E>(always(blow(new Error('the loader ran'))));
}

const watchers = new Set<(reason: unknown) => void>();

export interface UnhandledWatch {
  readonly seen: readonly unknown[];
  readonly stop: () => void;
}

export function watchUnhandled(): UnhandledWatch {
  const seen: unknown[] = [];
  const note = (reason: unknown): void => {
    seen.push(reason);
  };
  watchers.add(note);
  process.on('unhandledRejection', note);
  return {
    seen,
    stop: (): void => {
      process.off('unhandledRejection', note);
    },
  };
}

export function stopWatching(): void {
  for (const note of watchers) process.off('unhandledRejection', note);
  watchers.clear();
}
