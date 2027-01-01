import { airlock, airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { EMPTY_STORED } from '../reader/poll.ts';
import { storedComments, storedTime } from '../reader/answers.ts';
import type { CommentStore } from '../reader/types.ts';
import { BoardError } from './board-error.ts';

interface Listening {
  addEventListener: (type: string, listener: () => void) => void;
}

export interface IdbRequest<T> extends Listening {
  readonly result: T;
  readonly error: unknown;
}

export interface IdbObjectStore {
  clear: () => unknown;
  put: (value: unknown, key?: string) => unknown;
  getAll: () => IdbRequest<unknown>;
  get: (key: string) => IdbRequest<unknown>;
}

export interface IdbTransaction extends Listening {
  readonly error: unknown;
  objectStore: (name: string) => IdbObjectStore;
}

export interface IdbDatabase {
  readonly objectStoreNames: { contains: (name: string) => boolean };
  createObjectStore: (name: string, options?: { readonly keyPath: string }) => unknown;
  transaction: (names: readonly string[], mode: 'readonly' | 'readwrite') => IdbTransaction;
}

export interface IdbHost {
  readonly indexedDB: { open: (name: string, version: number) => IdbRequest<IdbDatabase> };
}

const DATABASE = 'factory-board-provenance';
const COMMENTS = 'comments';
const READS = 'reads';
const READS_KEY = 'times';
const VERSION = 2;
const BOTH: readonly string[] = Object.freeze([COMMENTS, READS]);

export function indexedDBStore(host: IdbHost): SyncResult<CommentStore, BoardError> {
  return airlockSync(
    () => {
      const access = airlock({
        classify: (thrown) => new BoardError({ message: errorMessage(thrown) }),
        retryOnError: false,
      });
      let opening: Promise<IdbDatabase> | undefined;
      const requested = async <T>(request: IdbRequest<T>): Promise<T> => {
        const { promise, resolve, reject } = Promise.withResolvers<T>();
        request.addEventListener('success', () => {
          resolve(request.result);
        });
        request.addEventListener('error', () => {
          reject(new BoardError({ message: errorMessage(request.error) }));
        });
        return promise;
      };
      const completed = async (transaction: IdbTransaction): Promise<void> => {
        const { promise, resolve, reject } = Promise.withResolvers<undefined>();
        transaction.addEventListener('complete', () => {
          resolve(undefined);
        });
        for (const type of ['error', 'abort']) {
          transaction.addEventListener(type, () => {
            reject(new BoardError({ message: errorMessage(transaction.error) }));
          });
        }
        await promise;
      };
      const opened = async (): Promise<IdbDatabase> => {
        const request = host.indexedDB.open(DATABASE, VERSION);
        request.addEventListener('upgradeneeded', () => {
          const { result } = request;
          if (!result.objectStoreNames.contains(COMMENTS)) {
            result.createObjectStore(COMMENTS, { keyPath: 'id' });
          }
          if (!result.objectStoreNames.contains(READS)) result.createObjectStore(READS);
        });
        return requested(request);
      };
      const database = async (): Promise<IdbDatabase> => {
        opening ??= opened();
        const pending = opening;
        let isOpen = false;
        try {
          const found = await pending;
          isOpen = true;
          return found;
        } finally {
          if (!isOpen && opening === pending) opening = undefined;
        }
      };
      return {
        load: async () => {
          const read = access(async () => {
            const transaction = (await database()).transaction(BOTH, 'readonly');
            const [rows, times] = await Promise.all([
              requested(transaction.objectStore(COMMENTS).getAll()),
              requested(transaction.objectStore(READS).get(READS_KEY)),
            ]);
            return {
              comments: storedComments(rows),
              ...(storedTime(times, 'truncated') === 1 ? { truncated: true } : {}),
              lastFullAt: storedTime(times, 'lastFullAt'),
              lastOkAt: storedTime(times, 'lastOkAt'),
            };
          });
          const result = await read({});
          return result.kind === 'ok' ? result.value : EMPTY_STORED;
        },
        save: async ({ comments, lastFullAt, lastOkAt, truncated }) => {
          const write = access(async () => {
            const transaction = (await database()).transaction(BOTH, 'readwrite');
            const store = transaction.objectStore(COMMENTS);
            store.clear();
            for (const comment of comments) store.put(comment);
            transaction
              .objectStore(READS)
              .put(
                { lastFullAt, lastOkAt, ...(truncated === true ? { truncated: 1 } : {}) },
                READS_KEY,
              );
            await completed(transaction);
          });
          await write({});
        },
      };
    },
    (thrown) => new BoardError({ message: errorMessage(thrown) }),
  );
}
