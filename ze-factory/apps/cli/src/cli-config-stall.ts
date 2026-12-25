import { DEFAULT_STALL } from '@better-effect/zf-model';
import type { StallConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'stall';

export function stallIn(root: unknown, problems: string[]): { readonly stall?: StallConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: keyof StallConfig): number => {
    const found = wholeIn(section, key, DEFAULT_STALL[key], 0);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_STALL[key];
  };
  return { stall: { afterMinutes: whole('afterMinutes'), maxRuns: whole('maxRuns') } };
}
