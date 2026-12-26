import { flowLimitOf } from '@better-effect/zf-process-rules';
import type { CandidatePorts } from './candidate-ports.ts';
import { claimTurns } from './claim-turn.ts';
import type { ClaimTurns } from './claim-turn.ts';

export const CLAIM_PARALLEL_KEY = 'claim-parallel';
export const DEFAULT_CLAIM_PARALLEL = 1;

export function claimParallelOf(limitsText: string, maxItems: number | null): number {
  if (maxItems !== null) return DEFAULT_CLAIM_PARALLEL;
  const read = flowLimitOf(limitsText, CLAIM_PARALLEL_KEY);
  return read.kind === 'valid' && read.value > 0 ? read.value : DEFAULT_CLAIM_PARALLEL;
}

export function slotWidthOf(
  ports: Pick<CandidatePorts, 'limitsText' | 'parallelClaims'>,
  maxItems: number | null,
): number {
  const limit = claimParallelOf(ports.limitsText, maxItems);
  const { parallelClaims = 0 } = ports;
  return parallelClaims > 0 ? Math.min(limit, parallelClaims) : limit;
}

export interface PacedPass {
  readonly ports: CandidatePorts;
  readonly turns: ClaimTurns;
}

export function pacedPass(ports: CandidatePorts): PacedPass {
  const { parallelClaims = 0, writeWidth = 0 } = ports;
  if (parallelClaims <= 0) return { ports, turns: claimTurns(writeWidth) };
  const width = writeWidth > 0 ? Math.min(writeWidth, parallelClaims) : parallelClaims;
  const turns = claimTurns(width);
  let isSlow = false;
  const onLimit = (): void => {
    if (isSlow) return;
    isSlow = true;
    turns.slow();
    ports.log.event({ event: 'claim-pass-slowed', detail: { from: width, to: 1 } });
  };
  return { ports: { ...ports, writeWidth: width, onLimit }, turns };
}
