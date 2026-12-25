export interface StallConfig {
  readonly afterMinutes: number;
}

export const DEFAULT_STALL: StallConfig = Object.freeze({ afterMinutes: 10 });
