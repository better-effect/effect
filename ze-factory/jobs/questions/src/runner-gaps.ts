import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
interface Gap {
  readonly from: number;
  readonly until: number;
}
export const runnerGapsOf: (comments: readonly TrackerComment[], from: number) => readonly Gap[] =
  notImplemented;
