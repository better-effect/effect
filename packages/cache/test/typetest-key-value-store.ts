import type { KeyValueStore as CoreKeyValueStore } from '@better-effect/core';
import type { KeyValueStore as CacheKeyValueStore, StoredEntry } from '../src/index.ts';
import { expectEqual } from './support/expect-type.ts';

expectEqual<CacheKeyValueStore, CoreKeyValueStore>();
expectEqual<CacheKeyValueStore<StoredEntry>, CoreKeyValueStore<StoredEntry>>();
