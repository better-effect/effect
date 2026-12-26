import { CREATES_MIN, DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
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
  const createsPerHour = whole('createsPerHour', 0);
  if (createsPerHour > 0 && createsPerHour < CREATES_MIN) {
    problems.push(
      `${KEY}.createsPerHour (use 0 for no limit, or at least ${String(CREATES_MIN)}: a new issue with a parent needs ${String(CREATES_MIN)} creates)`,
    );
  }
  return {
    cacheEntries: whole('cacheEntries', 0),
    reservePercent: whole('reservePercent', 0),
    shareMs: whole('shareMs', 0),
    heldEveryMs: whole('heldEveryMs', 0),
    etagSaveMs: whole('etagSaveMs', 0),
    writeGapMs: whole('writeGapMs', 0),
    createsPerHour,
    claimPercent: whole('claimPercent', 0),
    firstPercent: whole('firstPercent', 0),
    claimCreates: whole('claimCreates', 0),
    batchMs: whole('batchMs', 0),
    beatGridMs: whole('beatGridMs', 0),
  };
}

export function ghBudgetIn(
  root: unknown,
  problems: string[],
): { readonly ghBudget?: GhBudgetConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  return section === undefined ? {} : { ghBudget: sectionOf(section, problems) };
}
