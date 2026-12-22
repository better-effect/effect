import { airlock, airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { storedComments } from '../reader/answers.ts';
import type { CommentStore } from '../reader/types.ts';
import { BoardError } from './board-error.ts';

const DATABASE = 'factory-board';
const STORE = 'comments';
const VERSION = 1;

export function indexedDBStore(host: {
  readonly indexedDB: IDBFactory;
}): SyncResult<CommentStore, BoardError> {
  return airlockSync(
    () => {
      const access = airlock({
        classify: (thrown) => new BoardError({ message: errorMessage(thrown) }),
        retryOnError: false,
      });
      const requested = async <T>(request: IDBRequest<T>): Promise<T> =>
        new Promise((resolve, reject) => {
          request.addEventListener('success', () => {
            resolve(request.result);
          });
          request.addEventListener('error', () => {
            reject(new BoardError({ message: errorMessage(request.error) }));
          });
        });
      const completed = async (transaction: IDBTransaction): Promise<void> =>
        new Promise((resolve, reject) => {
          transaction.addEventListener('complete', () => {
            resolve();
          });
          transaction.addEventListener('error', () => {
            reject(new BoardError({ message: errorMessage(transaction.error) }));
          });
          transaction.addEventListener('abort', () => {
            reject(new BoardError({ message: errorMessage(transaction.error) }));
          });
        });
      let opening: Promise<IDBDatabase> | undefined;
      const database = async (): Promise<IDBDatabase> => {
        const request = host.indexedDB.open(DATABASE, VERSION);
        request.addEventListener('upgradeneeded', () => {
          request.result.createObjectStore(STORE, { keyPath: 'id' });
        });
        opening ??= requested(request);
        return opening;
      };
      return {
        load: async () => {
          const read = access(async () => {
            const transaction = (await database()).transaction(STORE, 'readonly');
            return storedComments(await requested(transaction.objectStore(STORE).getAll()));
          });
          const result = await read({});
          return result.kind === 'ok' ? result.value : [];
        },
        save: async (comments) => {
          const write = access(async () => {
            const transaction = (await database()).transaction(STORE, 'readwrite');
            const store = transaction.objectStore(STORE);
            store.clear();
            for (const comment of comments) store.put(comment);
            await completed(transaction);
          });
          await write({});
        },
      };
    },
    (thrown) => new BoardError({ message: errorMessage(thrown) }),
  );
}
