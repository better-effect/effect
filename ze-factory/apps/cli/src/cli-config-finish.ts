import { DEFAULT_FINISH_POOL } from '@better-effect/zf-model';
import type { FinishPoolConfig } from '@better-effect/zf-model';
import { flag, optional, poolSize, section, sectionRecordIn } from './cli-config-section.ts';

const MAX_POOL_SIZE = 64;
const CARRY = 'finish.carryFacts';

export const FINISH = Object.freeze(
  section({
    holdSlot: flag(DEFAULT_FINISH_POOL.holdSlot),
    poolSize: poolSize(DEFAULT_FINISH_POOL.poolSize, MAX_POOL_SIZE),
    carryFacts: optional(flag(false)),
  }),
);

function withoutCarry(finish: FinishPoolConfig): FinishPoolConfig {
  return { holdSlot: finish.holdSlot, poolSize: finish.poolSize };
}

export function finishPoolIn(
  root: Record<string, unknown>,
  problems: string[],
): { readonly finish?: FinishPoolConfig } {
  const found = sectionRecordIn(root, 'finish', problems);
  if (found === undefined) return {};
  const count = problems.length;
  const finish = FINISH.read(found, 'finish', problems);
  const added = problems.slice(count);
  if (added.some((problem) => problem !== CARRY)) return {};
  return { finish: added.length === 0 ? finish : withoutCarry(finish) };
}
