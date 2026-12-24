export interface GhBudgetConfig {
  readonly cacheEntries: number;
  readonly reservePercent: number;
  readonly shareMs: number;
}

export const DEFAULT_GH_BUDGET: GhBudgetConfig = Object.freeze({
  cacheEntries: 1000,
  reservePercent: 15,
  shareMs: 15_000,
});
