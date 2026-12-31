import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { AUTO_SIZE, DEFAULT_FINISH_POOL } from '@better-effect/zf-model';
import type { FinishPoolConfig, PoolSize } from '@better-effect/zf-model';
import { poolSizeIn } from './cli-config-section.ts';

export const MAX_POOL_SIZE = 64;

function fits(size: PoolSize | undefined): size is PoolSize {
  return size === AUTO_SIZE || (size !== undefined && size <= MAX_POOL_SIZE);
}

function carryFactsIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<FinishPoolConfig, 'carryFacts'> {
  if (!Object.hasOwn(section, 'carryFacts')) return {};
  const { carryFacts } = section;
  if (isBoolean(carryFacts)) return { carryFacts };
  problems.push('finish.carryFacts');
  return {};
}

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
  const poolSize = poolSizeIn(section, 'poolSize', DEFAULT_FINISH_POOL.poolSize);
  if (!isBoolean(holdSlot)) problems.push('finish.holdSlot');
  if (!fits(poolSize)) problems.push('finish.poolSize');
  const carried = carryFactsIn(section, problems);
  return isBoolean(holdSlot) && fits(poolSize)
    ? { finish: { holdSlot, poolSize, ...carried } }
    : {};
}
