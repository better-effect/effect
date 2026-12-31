export type AheadState = 'red' | 'green';

export interface PrepareAheadConfig {
  readonly count: number;
  readonly states: readonly AheadState[];
  readonly everySeconds: number;
  readonly maxAgeMinutes: number;
  readonly minFreeGb: number;
}

export const AHEAD_EVERY_MIN = 10;
export const AHEAD_AGE_MIN = 10;
export const AHEAD_DISK_MIN = 1;
export const AHEAD_STATE_NAMES: readonly AheadState[] = Object.freeze(['red', 'green']);

export const DEFAULT_PREPARE_AHEAD: PrepareAheadConfig = Object.freeze({
  count: 0,
  states: AHEAD_STATE_NAMES,
  everySeconds: 120,
  maxAgeMinutes: 180,
  minFreeGb: 40,
});
