export interface UnblockConfig {
  readonly enabled: boolean;
  readonly perPass: number;
}

export interface StallConfig {
  readonly afterMinutes: number;
  readonly maxRuns: number;
  readonly withoutLimit?: boolean;
  readonly rootsFirst?: boolean;
  readonly unblock?: UnblockConfig;
  readonly ownerWaits?: number;
}

export const DEFAULT_UNBLOCK: UnblockConfig = Object.freeze({ enabled: false, perPass: 5 });

export const DEFAULT_STALL: StallConfig = Object.freeze({ afterMinutes: 10, maxRuns: 0 });
