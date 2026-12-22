import { notImplemented } from '@better-effect/kernel';
import { BOARD_CONFIG } from '../config.ts';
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
  load: notImplemented,
  save: notImplemented,
});

export const runPolling: (deps: PollDeps) => Promise<void> = notImplemented;
