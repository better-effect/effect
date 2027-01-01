import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
export const recentClaims: (
  comments: readonly TrackerComment[],
  machine: string,
  now: number,
) => readonly number[] = notImplemented;
