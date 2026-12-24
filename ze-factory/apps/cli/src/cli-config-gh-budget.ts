import { isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import type { GhBudgetConfig } from '@better-effect/zf-model';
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
  };
}

export function ghBudgetIn(
  root: unknown,
  problems: string[],
): { readonly ghBudget?: GhBudgetConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const section = root[KEY];
  if (!isRecord(section)) {
    problems.push(KEY);
    return {};
  }
  return { ghBudget: sectionOf(section, problems) };
}
