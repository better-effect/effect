export interface StallConfig {
  readonly afterMinutes: number;
  readonly maxRuns: number;
}

export const DEFAULT_STALL: StallConfig = Object.freeze({ afterMinutes: 10, maxRuns: 0 });
