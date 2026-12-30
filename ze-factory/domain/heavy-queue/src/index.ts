export { memoryLanes } from './memory-lanes.ts';
export { mostLanesOf } from './cpu-control.ts';
export { DEFAULT_POLL_MS, NO_LANE, heavyQueue } from './queue.ts';
export type { HeavyQueue, HeavyQueueDeps, HeavyQueueOptions, Queued } from './queue.ts';
export type { QueuePlace } from './queue-places.ts';
export type { HeavyGroup, HeavyKind, HeavyRequest, HeavyResult } from './queue-state.ts';
export {
  DROPPED_TEXT,
  HEAVY_PROGRAM,
  LABEL_WORDS,
  RSTEST_MARK,
  heavyOf,
  labelOf,
  queuedExec,
} from './queued-exec.ts';
export type { QueuedOwner } from './queued-exec.ts';
