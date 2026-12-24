export interface GhBudgetConfig {
  readonly cacheEntries: number;
  readonly reservePercent: number;
  readonly shareMs: number;
  readonly heldEveryMs: number;
  readonly etagSaveMs: number;
}

export const DEFAULT_GH_BUDGET: GhBudgetConfig = Object.freeze({
  cacheEntries: 1000,
  reservePercent: 15,
  shareMs: 15_000,
  heldEveryMs: 60_000,
  etagSaveMs: 60_000,
});
