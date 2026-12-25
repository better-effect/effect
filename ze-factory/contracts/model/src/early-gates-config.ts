export interface EarlyGatesConfig {
  readonly enabled: boolean;
}

export const DEFAULT_EARLY_GATES: EarlyGatesConfig = Object.freeze({ enabled: false });
