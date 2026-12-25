import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_FINISH_POOL } from '@better-effect/zf-model';
import type { FinishPoolConfig } from '@better-effect/zf-model';
import { wholeIn } from './cli-config-tuning.ts';

export const MAX_POOL_SIZE = 64;

export function finishPoolIn(
  root: Record<string, unknown>,
  problems: string[],
): { readonly finish?: FinishPoolConfig } {
  if (!Object.hasOwn(root, 'finish')) return {};
  const section = root['finish'];
  if (!isRecord(section)) {
    problems.push('finish');
    return {};
  }
  const holdSlot = Object.hasOwn(section, 'holdSlot')
    ? section['holdSlot']
    : DEFAULT_FINISH_POOL.holdSlot;
  const poolSize = wholeIn(section, 'poolSize', DEFAULT_FINISH_POOL.poolSize, 0);
  if (!isBoolean(holdSlot)) problems.push('finish.holdSlot');
  if (poolSize === undefined || poolSize > MAX_POOL_SIZE) problems.push('finish.poolSize');
  return isBoolean(holdSlot) && poolSize !== undefined && poolSize <= MAX_POOL_SIZE
    ? { finish: { holdSlot, poolSize } }
    : {};
}
