export const LOAD_RENEW_MS = 5000;
const FULL_PERCENT = 100;

export interface CoresRule {
  readonly cores: number;
  readonly loadPerCore: number;
  readonly minFreeMemoryPercent: number;
  readonly floor: number;
  readonly ownJobLanes?: number;
}
export interface CoresView {
  readonly running: number;
  readonly young: number;
  readonly others: number;
  readonly load: number;
  readonly freeMemory: number;
}

function floorOf(rule: CoresRule, view: CoresView, most: number): number {
  const { cores, floor, loadPerCore, ownJobLanes = 0 } = rule;
  const own = Math.max(0, view.running + view.others - view.young);
  const otherLoad = view.load * cores - own;
  return otherLoad < loadPerCore * cores ? Math.max(floor, Math.min(most, ownJobLanes)) : floor;
}

export type WidthBy = 'memory' | 'unread' | 'cores' | 'load' | 'own-jobs' | 'fixed';
export interface ShortWidth {
  readonly lanes: number;
  readonly by: WidthBy;
}

export function shortWidthBy(rule: CoresRule, view: CoresView): ShortWidth {
  if (view.freeMemory * FULL_PERCENT < rule.minFreeMemoryPercent) return { lanes: 1, by: 'memory' };
  const most = Math.max(rule.floor, rule.cores - view.others);
  const spare = Math.floor((rule.loadPerCore - view.load) * rule.cores) - view.young;
  if (Number.isNaN(spare)) return { lanes: rule.floor, by: 'unread' };
  const byLoad = view.running + Math.max(0, spare);
  const floor = floorOf(rule, view, most);
  if (Math.max(floor, byLoad) >= most) return { lanes: most, by: 'cores' };
  if (byLoad > floor) return { lanes: byLoad, by: 'load' };
  return { lanes: floor, by: floor > rule.floor ? 'own-jobs' : 'fixed' };
}
