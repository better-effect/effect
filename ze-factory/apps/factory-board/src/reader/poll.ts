import { BOARD_CONFIG, POLL_MS } from '../config.ts';
import { mergeComments } from './answers.ts';
import { delayAfter } from './policy.ts';
import { readOnce } from './requests.ts';
import type { CommentStore, PollDeps, ReaderMemory } from './types.ts';

export const EMPTY_MEMORY: ReaderMemory = Object.freeze({
  comments: Object.freeze([]),
  pulls: Object.freeze([]),
  issues: Object.freeze([]),
  sweepLog: BOARD_CONFIG.sweepLog,
  questionsWaiting: undefined,
  pullsTotal: undefined,
  etag: undefined,
  lastFullAt: undefined,
  status: Object.freeze({
    lastOkAt: undefined,
    failure: undefined,
    limit: undefined,
    nextAt: undefined,
  }),
});

export const NO_STORE: CommentStore = Object.freeze({
  load: async () => await Promise.resolve([]),
  save: async () => {
    await Promise.resolve();
  },
});

async function restored(deps: PollDeps): Promise<ReaderMemory> {
  const loaded = await deps.store.load();
  const now = deps.now();
  const comments = mergeComments([], loaded, EMPTY_MEMORY.sweepLog, now);
  if (comments.length === 0) return EMPTY_MEMORY;
  const memory = { ...EMPTY_MEMORY, comments, lastFullAt: now };
  deps.publish(memory);
  return memory;
}

export async function runPolling(deps: PollDeps): Promise<void> {
  let memory = await restored(deps);
  while (deps.running()) {
    if (!deps.visible()) {
      await deps.wait(POLL_MS);
    } else {
      memory = await readOnce({ fetch: deps.fetch, now: deps.now, apiRoot: deps.apiRoot }, memory);
      deps.publish(memory);
      if (memory.status.failure === undefined) await deps.store.save(memory.comments);
      await deps.wait(delayAfter(memory, deps.now()));
    }
  }
}
