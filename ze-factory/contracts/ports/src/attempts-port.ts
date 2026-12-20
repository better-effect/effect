import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';

export interface AttemptLedger {
  readonly count: (issue: number, action: string) => Op<number, StateError>;
  readonly read: (issue: number, action: string) => Op<number, StateError>;
  readonly clear: (issue: number, action: string) => Op<void, StateError>;
  readonly clearItem: (issue: number) => Op<void, StateError>;
}
