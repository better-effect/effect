import { BOARD_CONFIG, POLL_MS } from '../config.ts';
import { timeOf } from '../model/order.ts';
import { mergeComments } from './answers.ts';
import { delayAfter } from './policy.ts';
import { readOnce } from './requests.ts';
import type { CommentStore, PollDeps, ReaderMemory, StoredBoard } from './types.ts';

export const EMPTY_MEMORY: ReaderMemory = Object.freeze({
  comments: Object.freeze([]),
  pulls: Object.freeze([]),
  issues: Object.freeze([]),
  sweepLog: BOARD_CONFIG.sweepLog,
  questionsWaiting: undefined,
  pullsTotal: undefined,
  etag: undefined,
  lastFullAt: undefined,
  lastGraphAt: undefined,
  status: Object.freeze({
    lastOkAt: undefined,
    failure: undefined,
    limit: undefined,
    nextAt: undefined,
    failures: 0,
  }),
});

export const EMPTY_STORED: StoredBoard = Object.freeze({
  comments: Object.freeze([]),
  lastFullAt: undefined,
  lastOkAt: undefined,
});

export const NO_STORE: CommentStore = Object.freeze({
  load: async () => await Promise.resolve(EMPTY_STORED),
  save: async () => {
    await Promise.resolve();
  },
});

function pastTime(time: number | undefined, now: number): number | undefined {
  return time !== undefined && time <= now ? time : undefined;
}

async function restored(deps: PollDeps): Promise<ReaderMemory> {
  const loaded = await deps.store.load();
  const now = deps.now();
  const comments = mergeComments([], loaded.comments, EMPTY_MEMORY.sweepLog, now);
  if (comments.length === 0) return EMPTY_MEMORY;
  const stale = timeOf(comments.at(-1)?.updatedAt ?? '') < now - BOARD_CONFIG.storeWindowMs;
  const lastFullAt = stale ? undefined : pastTime(loaded.lastFullAt, now);
  const status = { ...EMPTY_MEMORY.status, lastOkAt: pastTime(loaded.lastOkAt, now) };
  const memory = {
    ...EMPTY_MEMORY,
    comments,
    lastFullAt,
    status,
    ...(loaded.truncated === true ? { truncated: true } : {}),
  };
  deps.publish(memory);
  return memory;
}

function signatureOf(memory: ReaderMemory): string {
  const newest = memory.comments.at(-1);
  const parts = [
    memory.comments.length,
    newest?.id,
    newest?.updatedAt,
    memory.lastFullAt,
    memory.truncated,
  ];
  return parts.map(String).join('|');
}

export async function runPolling(deps: PollDeps): Promise<void> {
  let memory = await restored(deps);
  let saved = signatureOf(memory);
  while (deps.running()) {
    if (!deps.visible()) {
      await deps.wait(POLL_MS);
    } else {
      memory = await readOnce({ fetch: deps.fetch, now: deps.now, apiRoot: deps.apiRoot }, memory);
      deps.publish(memory);
      const signature = signatureOf(memory);
      if (memory.status.failure === undefined && signature !== saved) {
        const { comments, lastFullAt, status } = memory;
        await deps.store.save({
          comments,
          lastFullAt,
          lastOkAt: status.lastOkAt,
          ...(memory.truncated === true ? { truncated: true } : {}),
        });
        saved = signature;
      }
      await deps.wait(delayAfter(memory, deps.now()));
    }
  }
}
