import { FULL_READ_MS, LOW_BUDGET_MS, LOW_BUDGET_RATIO, POLL_MS, STALE_MS } from '../config.ts';
import type { BoardStatus, RateLimit, ReadKind, ReadStatus, ReaderMemory } from './types.ts';

export function readKindOf(memory: ReaderMemory, now: number): ReadKind {
  const { lastFullAt } = memory;
  return lastFullAt === undefined || now - lastFullAt >= FULL_READ_MS ? 'full' : 'delta';
}

function backoffOf(failures: number): number {
  return Math.min(POLL_MS * 2 ** Math.max(0, failures - 1), FULL_READ_MS);
}

function budgetDelay(limit: RateLimit | undefined, now: number): number {
  if (limit === undefined || limit.limit <= 0) return POLL_MS;
  if (limit.remaining / limit.limit >= LOW_BUDGET_RATIO) return POLL_MS;
  const until = limit.resetAt === undefined ? LOW_BUDGET_MS : limit.resetAt - now;
  return Math.max(POLL_MS, Math.min(LOW_BUDGET_MS, until));
}

export function delayAfter(memory: ReaderMemory, now: number): number {
  const { failure, failures, limit } = memory.status;
  if (failure === undefined) return budgetDelay(limit, now);
  if (failure.kind === 'limit' && failure.resetAt !== undefined) {
    return Math.max(POLL_MS, failure.resetAt - now);
  }
  return backoffOf(failures);
}

export function boardStatus(status: ReadStatus, now: number): BoardStatus {
  if (status.lastOkAt === undefined) return 'ERROR';
  return status.failure !== undefined && now - status.lastOkAt > STALE_MS ? 'STALE' : 'LIVE';
}
