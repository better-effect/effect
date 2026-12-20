import type { Op } from '@better-effect/kernel';
import type { StateError } from './errors.ts';
import type { PendingPorts } from './recover.ts';
import type { SignalPort, StateStore, StopFilePort } from './ports.ts';
import type { ClearInput, ClearOutcome } from './session-types.ts';
import type { EndLineInput, EndLineResult } from './sweep-lines.ts';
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
