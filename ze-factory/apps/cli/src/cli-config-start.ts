import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_START } from '@better-effect/zf-model';
import type { StartConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'start';

function sectionOf(source: Record<string, unknown>, problems: string[]): StartConfig {
  const flag = (key: 'claimFirst' | 'claimOnReady' | 'renewSupervisor' | 'savedLogin'): boolean => {
    if (!Object.hasOwn(source, key)) return DEFAULT_START[key];
    const found = source[key];
    if (isBoolean(found)) return found;
    problems.push(`${KEY}.${key}`);
    return DEFAULT_START[key];
  };
  const whole = (key: 'boardMaxAgeMinutes' | 'healthyMinutes'): number => {
    const found = wholeIn(source, key, DEFAULT_START[key]);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_START[key];
  };
  return {
    claimFirst: flag('claimFirst'),
    claimOnReady: flag('claimOnReady'),
    boardMaxAgeMinutes: whole('boardMaxAgeMinutes'),
    savedLogin: flag('savedLogin'),
    renewSupervisor: flag('renewSupervisor'),
    healthyMinutes: whole('healthyMinutes'),
  };
}

export function startIn(root: unknown, problems: string[]): { readonly start?: StartConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  return section === undefined ? {} : { start: sectionOf(section, problems) };
}
