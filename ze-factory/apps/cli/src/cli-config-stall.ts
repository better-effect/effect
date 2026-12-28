import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_STALL, DEFAULT_UNBLOCK } from '@better-effect/zf-model';
import type { StallConfig, UnblockConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'stall';
const UNBLOCK_KEY = 'unblock';

function wholeOf(
  section: Record<string, unknown>,
  field: { readonly name: string; readonly key: string; readonly min: number },
  fallback: number,
  problems: string[],
): number {
  const found = wholeIn(section, field.key, fallback, field.min);
  if (found === undefined) problems.push(`${field.name}.${field.key}`);
  return found ?? fallback;
}

function flagOf(
  section: Record<string, unknown>,
  field: { readonly name: string; readonly key: string },
  problems: string[],
): boolean {
  if (!Object.hasOwn(section, field.key)) return false;
  const found = section[field.key];
  if (isBoolean(found)) return found;
  problems.push(`${field.name}.${field.key}`);
  return false;
}

function unblockIn(
  section: Record<string, unknown>,
  problems: string[],
): { readonly unblock?: UnblockConfig } {
  if (!Object.hasOwn(section, UNBLOCK_KEY)) return {};
  const name = `${KEY}.${UNBLOCK_KEY}`;
  const found: string[] = [];
  const block = sectionRecordIn(section, UNBLOCK_KEY, found);
  if (block === undefined) {
    problems.push(name);
    return {};
  }
  const perPass = { name, key: 'perPass', min: 0 };
  return {
    unblock: {
      enabled: flagOf(block, { name, key: 'enabled' }, problems),
      perPass: wholeOf(block, perPass, DEFAULT_UNBLOCK.perPass, problems),
    },
  };
}

export function stallIn(root: unknown, problems: string[]): { readonly stall?: StallConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const whole = (key: 'afterMinutes' | 'maxRuns' | 'ownerWaits'): number =>
    wholeOf(section, { name: KEY, key, min: 0 }, DEFAULT_STALL[key] ?? 0, problems);
  const flag = (key: 'withoutLimit' | 'rootsFirst'): boolean =>
    flagOf(section, { name: KEY, key }, problems);
  const ownerWaits = whole('ownerWaits');
  const has = (key: string): boolean => Object.hasOwn(section, key);
  return {
    stall: {
      afterMinutes: whole('afterMinutes'),
      maxRuns: whole('maxRuns'),
      ...(has('withoutLimit') ? { withoutLimit: flag('withoutLimit') } : {}),
      ...(has('rootsFirst') ? { rootsFirst: flag('rootsFirst') } : {}),
      ...unblockIn(section, problems),
      ...(ownerWaits === 0 ? {} : { ownerWaits }),
    },
  };
}
