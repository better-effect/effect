export interface StateFileConfig {
  readonly offLoop: boolean;
}

export const DEFAULT_STATE_FILE: StateFileConfig = Object.freeze({ offLoop: false });
