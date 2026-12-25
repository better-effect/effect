import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';

export type LaneGroup = 'long' | 'short' | 'prepare' | 'check';

export type HeavyKind = 'gate' | 'prepare' | 'request' | 'upkeep' | 'check';

export interface LaneHolder {
  readonly pid: number;
  readonly home: string;
  readonly kind: HeavyKind;
  readonly slot: string;
  readonly issue: number;
  readonly label: string;
  readonly since: number;
  readonly follows?: boolean;
}
export interface LaneTaken {
  readonly lane: number;
  readonly release: () => Op<void>;
  readonly refresh: () => Op<void>;
}
export interface HeavyLanes {
  readonly take: (holder: LaneHolder) => Op<LaneTaken | undefined, StateError>;
}
