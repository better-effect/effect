import type { Op } from '@better-effect/kernel';
import type { PushPlan } from '@better-effect/zf-effects';
import type { ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import type { Held, Step } from './finish-common.ts';
import type { FinishDeps, FinishRequest } from './finish-types.ts';

export interface ActInput {
  readonly d: FinishDeps;
  readonly r: FinishRequest;
  readonly order: WorkOrder;
  readonly result: ResultFile;
  readonly push?: PushPlan;
  readonly notes?: readonly string[];
}
export type Stage = (a: ActInput, held: Held) => Op<Step, StateError>;
export const GO: Step = Object.freeze({ kind: 'go' });
