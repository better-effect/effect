import type { Board, Details, GhFailure } from '@better-effect/tools-pick';
import type { Op } from '@better-effect/kernel';
import type { Deferral } from './candidate-check.ts';
import type { VendorPolicy } from '@better-effect/zf-eligibility/internal/eligibility.ts';
import type { Limits } from '@better-effect/zf-model/internal/model.ts';
import type { PendingPorts } from './recover.ts';

export interface BoardRead {
  readonly board: Board;
  readonly details: Details;
  readonly loads?: () => { readonly hits: number; readonly calls: number };
}

export interface BoardSource {
  readonly board: (now: number) => Op<BoardRead, GhFailure>;
}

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
