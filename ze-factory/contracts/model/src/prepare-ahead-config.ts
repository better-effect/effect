export type AheadState = 'red' | 'green';

export interface PrepareAheadConfig {
  readonly count: number;
  readonly states: readonly AheadState[];
  readonly everySeconds: number;
  readonly maxAgeMinutes: number;
  readonly minFreeGb: number;
}

export const AHEAD_COUNT_MAX = 20;
export const AHEAD_EVERY_RANGE: readonly [number, number] = Object.freeze([10, 3600]);
export const AHEAD_AGE_RANGE: readonly [number, number] = Object.freeze([10, 1440]);
export const AHEAD_DISK_RANGE: readonly [number, number] = Object.freeze([1, 10_000]);
export const AHEAD_STATE_NAMES: readonly AheadState[] = Object.freeze(['red', 'green']);

export const DEFAULT_PREPARE_AHEAD: PrepareAheadConfig = Object.freeze({
  count: 0,
  states: AHEAD_STATE_NAMES,
  everySeconds: 120,
  maxAgeMinutes: 180,
  minFreeGb: 40,
});
