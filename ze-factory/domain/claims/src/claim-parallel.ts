import { flowLimitOf } from '@better-effect/zf-process-rules';

export const CLAIM_PARALLEL_KEY = 'claim-parallel';
export const DEFAULT_CLAIM_PARALLEL = 1;

export function claimParallelOf(limitsText: string, maxItems: number | null): number {
  if (maxItems !== null) return DEFAULT_CLAIM_PARALLEL;
  const read = flowLimitOf(limitsText, CLAIM_PARALLEL_KEY);
  return read.kind === 'valid' && read.value > 0 ? read.value : DEFAULT_CLAIM_PARALLEL;
}
