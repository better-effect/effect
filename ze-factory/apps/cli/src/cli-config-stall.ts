import { DEFAULT_STALL } from '@better-effect/zf-model';
import type { StallConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'stall';

export function stallIn(root: unknown, problems: string[]): { readonly stall?: StallConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const afterMinutes = wholeIn(section, 'afterMinutes', DEFAULT_STALL.afterMinutes, 0);
  if (afterMinutes === undefined) problems.push(`${KEY}.afterMinutes`);
  return { stall: { afterMinutes: afterMinutes ?? DEFAULT_STALL.afterMinutes } };
}
