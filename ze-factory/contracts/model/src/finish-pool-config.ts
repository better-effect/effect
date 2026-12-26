import type { SlotRecord } from './model.ts';
import type { PoolSize } from './pool-size.ts';

export interface FinishPoolConfig {
  readonly holdSlot: boolean;
  readonly poolSize: PoolSize;
  readonly carryFacts?: boolean;
}

export interface SeatLine {
  readonly seats: number;
  readonly spares: number;
  readonly slots: readonly string[];
}

export const DEFAULT_FINISH_POOL: FinishPoolConfig = Object.freeze({
  holdSlot: true,
  poolSize: 12,
});

export function inFinishPool(record: Pick<SlotRecord, 'phase' | 'run'>): boolean {
  return record.phase === 'finishing' && typeof record.run?.pooledAt === 'string';
}
