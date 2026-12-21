import { BOARD_CONFIG, POLL_MS } from '../config.ts';
import { delayAfter } from './policy.ts';
import { readOnce } from './requests.ts';
import type { PollDeps, ReaderMemory } from './types.ts';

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

export async function runPolling(deps: PollDeps): Promise<void> {
  let memory = EMPTY_MEMORY;
  while (deps.running()) {
    const token = deps.token();
    if (token === undefined || !deps.visible()) {
      await deps.wait(POLL_MS);
    } else {
      memory = await readOnce({ fetch: deps.fetch, now: deps.now, token }, memory);
      deps.publish(memory);
      await deps.wait(delayAfter(memory, deps.now()));
    }
  }
}
