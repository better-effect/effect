export interface GhBudgetConfig {
  readonly cacheEntries: number;
  readonly reservePercent: number;
  readonly shareMs: number;
  readonly heldEveryMs: number;
  readonly etagSaveMs: number;
  readonly writeGapMs: number;
  readonly createsPerHour: number;
  readonly claimPercent: number;
  readonly firstPercent: number;
  readonly claimCreates: number;
  readonly batchMs: number;
  readonly beatGridMs: number;
}

export const CREATES_MIN = 2;

export const DEFAULT_GH_BUDGET: GhBudgetConfig = Object.freeze({
  cacheEntries: 1000,
  reservePercent: 15,
  shareMs: 15_000,
  heldEveryMs: 60_000,
  etagSaveMs: 60_000,
  writeGapMs: 1000,
  createsPerHour: 400,
  claimPercent: 10,
  firstPercent: 4,
  claimCreates: 0,
  batchMs: 500,
  beatGridMs: 30_000,
});
