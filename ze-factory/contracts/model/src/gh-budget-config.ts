export interface GhBudgetConfig {
  readonly cacheEntries: number;
}

export const DEFAULT_GH_BUDGET: GhBudgetConfig = Object.freeze({
  cacheEntries: 1000,
});
