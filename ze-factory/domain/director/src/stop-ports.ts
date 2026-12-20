import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { PendingPorts } from '@better-effect/zf-claims/internal/recover.ts';
import type { SignalPort } from '@better-effect/zf-ports/internal/signals.ts';
import type { StateStore, StopFilePort } from '@better-effect/zf-ports/internal/files.ts';
import type {
  ClearInput,
  ClearOutcome,
} from '@better-effect/zf-sessions/internal/session-types.ts';
import type { EndLineInput, EndLineResult } from '@better-effect/zf-jobs/internal/sweep-lines.ts';
import type { FinishInput, FinishOutcome } from './steps.ts';

export interface StopMemory {
  lastTeamReadAt: number | undefined;
  teamStop: string | undefined;
  lastStatusAt: number | undefined;
  announced: boolean;
  readonly tripped: Set<string>;
}

export interface StopPorts extends PendingPorts {
  readonly store: StateStore;
  readonly stopFile: StopFilePort;
  readonly signals: SignalPort;
  readonly finish: (input: FinishInput) => Op<FinishOutcome, StateError>;
  readonly clear: (input: ClearInput) => Op<ClearOutcome, StateError>;
  readonly endLine: (input: EndLineInput) => Op<EndLineResult, StateError>;
  readonly memory: StopMemory;
}

export function createStopMemory(): StopMemory {
  return {
    lastTeamReadAt: undefined,
    teamStop: undefined,
    lastStatusAt: undefined,
    announced: false,
    tripped: new Set(),
  };
}
