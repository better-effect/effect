export const LOAD_RENEW_MS = 5000;
const FULL_PERCENT = 100;

export interface CoresRule {
  readonly cores: number;
  readonly loadPerCore: number;
  readonly minFreeMemoryPercent: number;
  readonly floor: number;
}
export interface CoresView {
  readonly running: number;
  readonly young: number;
  readonly others: number;
  readonly load: number;
  readonly freeMemory: number;
}

export function shortWidthOf(rule: CoresRule, view: CoresView): number {
  if (view.freeMemory * FULL_PERCENT < rule.minFreeMemoryPercent) return 1;
  const most = Math.max(rule.floor, rule.cores - view.others);
  const spare = Math.floor((rule.loadPerCore - view.load) * rule.cores) - view.young;
  if (Number.isNaN(spare)) return rule.floor;
  return Math.min(most, Math.max(rule.floor, view.running + Math.max(0, spare)));
}
