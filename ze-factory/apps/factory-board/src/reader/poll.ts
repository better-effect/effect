import { notImplemented } from '@better-effect/kernel';
import { BOARD_CONFIG } from '../config.ts';
import type { BoardStatus, PollDeps, ReadKind, ReadStatus, ReaderMemory } from './types.ts';

export const EMPTY_MEMORY: ReaderMemory = Object.freeze({
  comments: Object.freeze([]),
  pulls: Object.freeze([]),
  issues: Object.freeze([]),
  sweepLog: BOARD_CONFIG.sweepLog,
  questionsWaiting: undefined,
  etag: undefined,
  lastFullAt: undefined,
  status: Object.freeze({
    lastOkAt: undefined,
    failure: undefined,
    limit: undefined,
    nextAt: undefined,
  }),
});

export const readKindOf: (memory: ReaderMemory, now: number) => ReadKind = notImplemented;

export const delayAfter: (memory: ReaderMemory, now: number) => number = notImplemented;

export const boardStatus: (status: ReadStatus, now: number) => BoardStatus = notImplemented;

export const runPolling: (deps: PollDeps) => Promise<void> = notImplemented;
