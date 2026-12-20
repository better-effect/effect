import type { BoardSource } from '@better-effect/zf-ports/internal/board.ts';
import type { Deferral } from './candidate-check.ts';
import type { VendorPolicy } from '@better-effect/zf-eligibility/internal/eligibility.ts';
import type { Limits } from '@better-effect/zf-model/internal/model.ts';
import type { PendingPorts } from './recover.ts';

export type { BoardRead, BoardSource } from '@better-effect/zf-ports/internal/board.ts';

export interface CandidateMemory {
  readonly deferrals: Map<number, Deferral>;
  readonly said: Set<string>;
  readonly idleSeen: Set<string>;
}

export interface CandidatePorts extends PendingPorts {
  readonly source: BoardSource;
  readonly policy: VendorPolicy;
  readonly limits: Limits;
  readonly limitsText: string;
  readonly first: readonly number[];
  readonly once: boolean;
  readonly states?: readonly string[];
  readonly memory: CandidateMemory;
}

export function createCandidateMemory(): CandidateMemory {
  return { deferrals: new Map(), said: new Set(), idleSeen: new Set() };
}
