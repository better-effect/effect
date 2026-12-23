import { isBoolean, isRecord, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_ORDER_SPEED } from '@better-effect/zf-model';
import type { OrderSpeedConfig } from '@better-effect/zf-model';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'orderSpeed';

function flagIn(
  source: Record<string, unknown>,
  key: 'upfrontScratch',
  problems: string[],
): boolean {
  if (!Object.hasOwn(source, key)) return DEFAULT_ORDER_SPEED[key];
  const found = propertyOf(source, key, isBoolean);
  if (found === undefined) problems.push(`${KEY}.${key}`);
  return found ?? DEFAULT_ORDER_SPEED[key];
}

function millisecondsIn(source: Record<string, unknown>, problems: string[]): number {
  const key = 'nextQuestionCacheMs';
  const found = wholeIn(source, key, DEFAULT_ORDER_SPEED[key], Number.MAX_SAFE_INTEGER, 0);
  if (found === undefined) problems.push(`${KEY}.${key}`);
  return found ?? DEFAULT_ORDER_SPEED[key];
}

export function orderSpeedIn(
  root: unknown,
  problems: string[],
): { readonly orderSpeed?: OrderSpeedConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const section = root[KEY];
  if (!isRecord(section)) {
    problems.push(KEY);
    return {};
  }
  return {
    orderSpeed: {
      nextQuestionCacheMs: millisecondsIn(section, problems),
      upfrontScratch: flagIn(section, 'upfrontScratch', problems),
    },
  };
}
