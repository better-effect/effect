import type { Op } from '@better-effect/core';
import { memo } from '../src/index.ts';
import type {
  KeyValueStore,
  MemoPersistOptions,
  StandardSchemaLike,
  StoredEntry,
} from '../src/index.ts';
import type { Equal } from './support/expect-type.ts';

interface User {
  readonly id: string;
  readonly name: string;
}

interface KeyvShaped {
  readonly get: (key: string) => Promise<StoredEntry | undefined>;
  readonly set: (key: string, value: StoredEntry, ttl?: number) => Promise<boolean>;
  readonly delete: (key: string) => Promise<boolean>;
}

interface SpecSchema<Out> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) =>
      | { readonly value: Out; readonly issues?: undefined }
      | { readonly issues: readonly { readonly message: string }[] }
      | Promise<
          | { readonly value: Out; readonly issues?: undefined }
          | { readonly issues: readonly { readonly message: string }[] }
        >;
    readonly types?: { readonly input: unknown; readonly output: Out } | undefined;
  };
}

declare const loadUser: (id: string) => Op<User, never, never>;
declare const map: Map<string, StoredEntry>;
declare const texts: Map<string, string>;
declare const keyv: KeyvShaped;
declare const userSchema: SpecSchema<User>;
declare const untyped: {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => { readonly value: User };
  };
};
declare const idSchema: StandardSchemaLike<{ readonly id: string }>;

export const fromMap: KeyValueStore<StoredEntry> = map;
export const fromKeyv: KeyValueStore<StoredEntry> = keyv;
// @ts-expect-error -- [criterion 11] a store of strings does not hold entries
export const fromTexts: KeyValueStore<StoredEntry> = texts;

export const standardValidator: StandardSchemaLike<User> = userSchema;
export const handWritten: StandardSchemaLike<User> = untyped;
export const kinds: Equal<StoredEntry['kind'], 'ok' | 'failure'> = true;

export const persisted = (): unknown =>
  memo(loadUser, { persist: { store: map, namespace: 'users', value: userSchema } });

export const narrowValue = (): unknown =>
  // @ts-expect-error -- [criterion 11] the validator output lacks `name`
  memo(loadUser, { persist: { store: map, namespace: 'users', value: idSchema } });

export const noFailure: MemoPersistOptions<User, never> = {
  store: keyv,
  namespace: 'users',
  value: userSchema,
};

// @ts-expect-error -- [criterion 11] `namespace` is required
export const noNamespace: MemoPersistOptions<User, never> = { store: map, value: userSchema };
// @ts-expect-error -- [criterion 11] `store` is required
export const noStore: MemoPersistOptions<User, never> = { namespace: 'n', value: userSchema };
// @ts-expect-error -- [criterion 11] `value` is required
export const noValue: MemoPersistOptions<User, never> = { store: map, namespace: 'n' };

export const oldName = (): unknown =>
  // @ts-expect-error -- [criterion 11] the option is `persist`, not `store`
  memo(loadUser, { store: { store: map, namespace: 'users', value: userSchema } });
