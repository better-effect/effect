export interface GhBudgetConfig {
  readonly cacheEntries: number;
  readonly reservePercent: number;
}

export const DEFAULT_GH_BUDGET: GhBudgetConfig = Object.freeze({
  cacheEntries: 1000,
  reservePercent: 15,
});
