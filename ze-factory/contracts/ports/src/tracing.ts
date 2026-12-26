import type { Op } from '@better-effect/kernel';
import type { RawAttributes } from '@better-effect/zf-model';

export interface RunPlace {
  readonly runID: string;
  readonly name: string;
  readonly attributes: RawAttributes;
}
export interface RootPlace {
  readonly name: string;
  readonly inStart?: boolean;
  readonly attributes?: () => RawAttributes;
}
export interface EndedRun {
  readonly runID: string;
  readonly from: number;
  readonly to: number;
  readonly attributes: RawAttributes;
  readonly failed: boolean;
}
export interface Tracing {
  readonly run: <A, E>(place: RunPlace, work: Op<A, E>) => Op<A, E>;
  readonly root: <A, E>(place: RootPlace, work: Op<A, E>) => Op<A, E>;
  readonly runEnded: (run: EndedRun) => void;
  readonly startEnded: () => void;
}
