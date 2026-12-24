import { DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import type { GhBudgetConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'ghBudget';

function sectionOf(source: Record<string, unknown>, problems: string[]): GhBudgetConfig {
  const whole = (key: keyof GhBudgetConfig, min: number): number => {
    const found = wholeIn(source, key, DEFAULT_GH_BUDGET[key], min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_GH_BUDGET[key];
  };
  return {
    cacheEntries: whole('cacheEntries', 0),
    reservePercent: whole('reservePercent', 0),
    shareMs: whole('shareMs', 0),
    heldEveryMs: whole('heldEveryMs', 0),
    etagSaveMs: whole('etagSaveMs', 0),
    writeGapMs: whole('writeGapMs', 0),
    createsPerHour: whole('createsPerHour', 0),
  };
}

export function ghBudgetIn(
  root: unknown,
  problems: string[],
): { readonly ghBudget?: GhBudgetConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  return section === undefined ? {} : { ghBudget: sectionOf(section, problems) };
}
