import { notImplemented } from '@better-effect/kernel';
import type { CommentStore } from '../reader/types.ts';

export const indexedDBStore: (factory: IDBFactory) => CommentStore = notImplemented;
