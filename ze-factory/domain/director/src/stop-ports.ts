import type { Op } from '@better-effect/kernel';
import type { BreakerConfig, StateError } from '@better-effect/zf-model';
import type { PendingPorts } from '@better-effect/zf-claims';
import type { SignalPort, StateStore, StopFilePort } from '@better-effect/zf-ports';
import type { EndInput, EndOutcome } from '@better-effect/zf-sessions';
import type { EndLineInput, EndLineResult } from '@better-effect/zf-team-log';
import type { FinishInput, FinishOutcome } from './steps.ts';

export interface StopMemory {
  lastTeamReadAt: number | undefined;
  teamStop: string | undefined;
  teamReadSince: string | undefined;
  teamFullAt: number | undefined;
  lastStatusAt: number | undefined;
  announced: boolean;
  readonly tripped: Set<string>;
}

export interface StopPorts extends PendingPorts {
  readonly store: StateStore;
  readonly stopFile: StopFilePort;
  readonly signals: SignalPort;
  readonly finish: (input: FinishInput) => Op<FinishOutcome, StateError>;
  readonly end: (input: EndInput) => Op<EndOutcome, StateError>;
  readonly endLine: (input: EndLineInput) => Op<EndLineResult, StateError>;
  readonly memory: StopMemory;
  readonly breakers: BreakerConfig;
  readonly slotInRow: number;
  readonly markerHeads: readonly string[];
}

export function createStopMemory(): StopMemory {
  return {
    lastTeamReadAt: undefined,
    teamStop: undefined,
    teamReadSince: undefined,
    teamFullAt: undefined,
    lastStatusAt: undefined,
    announced: false,
    tripped: new Set(),
  };
}
