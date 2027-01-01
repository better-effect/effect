import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';

export interface ItemChange {
  readonly number: number;
  readonly updatedAt: string;
}

export interface ItemChanges {
  readonly rows: readonly ItemChange[];
  readonly whole: boolean;
}

export interface EdgeEvent {
  readonly id: number;
  readonly number: number;
}

export interface ItemEvents {
  readonly ids: readonly number[];
  readonly edges: readonly EdgeEvent[];
}

export interface ThreadState {
  readonly number: number;
  readonly kind: 'Issue' | 'PullRequest' | 'missing';
  readonly state: 'OPEN' | 'CLOSED' | 'MERGED' | 'missing';
  readonly updatedAt: string;
}
export interface ChangeFeedPort {
  readonly threadStates?: (numbers: readonly number[]) => Op<readonly ThreadState[], TrackerError>;
  readonly itemsSince: (since: string | undefined) => Op<ItemChanges, TrackerError>;
  readonly newestEvents: () => Op<ItemEvents, TrackerError>;
}
