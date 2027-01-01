import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
export interface Drops {
  readonly count: number;
  readonly since: number;
  readonly reason: string;
}
export const droppedRunsOf: (
  comments: readonly TrackerComment[],
  from: number,
) => Drops | undefined = notImplemented;
