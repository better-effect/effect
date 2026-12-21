import { FULL_READ_MS, POLL_MS, STALE_MS } from '../config.ts';
import type { BoardStatus, ReadKind, ReadStatus, ReaderMemory } from './types.ts';

export function readKindOf(memory: ReaderMemory, now: number): ReadKind {
  const { lastFullAt } = memory;
  return lastFullAt === undefined || now - lastFullAt >= FULL_READ_MS ? 'full' : 'delta';
}

export function delayAfter(memory: ReaderMemory, now: number): number {
  const { failure } = memory.status;
  if (failure?.kind !== 'limit' || failure.resetAt === undefined) return POLL_MS;
  return Math.max(POLL_MS, failure.resetAt - now);
}

export function boardStatus(status: ReadStatus, now: number): BoardStatus {
  if (status.lastOkAt === undefined) return 'ERROR';
  return status.failure !== undefined && now - status.lastOkAt > STALE_MS ? 'STALE' : 'LIVE';
}
