import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
export interface SilentMachine {
  readonly machine: string;
  readonly since: number;
}
export const silentMachinesOf: (
  comments: readonly TrackerComment[],
  now: number,
) => readonly SilentMachine[] = notImplemented;
