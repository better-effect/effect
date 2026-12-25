import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_START } from '@better-effect/zf-model';
import type { StartConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'start';

function sectionOf(source: Record<string, unknown>, problems: string[]): StartConfig {
  const flag = (key: 'claimFirst' | 'savedLogin'): boolean => {
    if (!Object.hasOwn(source, key)) return DEFAULT_START[key];
    const found = source[key];
    if (isBoolean(found)) return found;
    problems.push(`${KEY}.${key}`);
    return DEFAULT_START[key];
  };
  const age = wholeIn(source, 'boardMaxAgeMinutes', DEFAULT_START.boardMaxAgeMinutes);
  if (age === undefined) problems.push(`${KEY}.boardMaxAgeMinutes`);
  return {
    claimFirst: flag('claimFirst'),
    boardMaxAgeMinutes: age ?? DEFAULT_START.boardMaxAgeMinutes,
    savedLogin: flag('savedLogin'),
  };
}

export function startIn(root: unknown, problems: string[]): { readonly start?: StartConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  return section === undefined ? {} : { start: sectionOf(section, problems) };
}
