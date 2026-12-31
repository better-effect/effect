export interface ReadyBufferConfig {
  readonly size: number;
  readonly parallel: number;
  readonly trees: number;
  readonly everySeconds: number;
  readonly maxAgeMinutes: number;
  readonly keepForRun?: boolean;
}

export const READY_PARALLEL_MIN = 1;
export const READY_EVERY_MIN = 5;
export const READY_AGE_MIN = 2;

export const DEFAULT_READY_BUFFER: ReadyBufferConfig = Object.freeze({
  size: 0,
  parallel: 4,
  trees: 0,
  everySeconds: 15,
  maxAgeMinutes: 20,
});
