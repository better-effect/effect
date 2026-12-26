import type { Op } from '@better-effect/kernel';
import type { BoardSource, MergeQueuePort } from '@better-effect/zf-ports';
import type { Deferral } from './candidate-check.ts';
import type { VendorPolicy } from '@better-effect/zf-eligibility';
import type {
  ClaimChecksConfig,
  FlowConfig,
  Limits,
  PrLinesConfig,
  SeatLine,
  SkipCode,
  StageViewsConfig,
  StallConfig,
} from '@better-effect/zf-model';
import type { MainHeadMemory } from './claim-types.ts';
import type { PendingPorts } from './recover.ts';
import type { QueuedWait } from './candidate-queued.ts';
import type { Refusal } from './candidate-refusals.ts';
import type { DecideGapMemory } from './decide-gap.ts';
import type { OwnerWaitsMemory } from './owner-waits.ts';
import type { SlotPass } from './slot-pass.ts';
import type { OwedNote } from './escalation.ts';
import type { Peers } from './claim-share.ts';

export type { BoardRead, BoardSource } from '@better-effect/zf-ports';

export interface StageFailure {
  readonly count: number;
  readonly nextTryAt: number;
}

export interface StallMemory {
  idleSince: number | undefined;
  said:
    | { readonly at: number; readonly picture: string; readonly roots: readonly number[] }
    | undefined;
}

export interface PrLinesMemory {
  at: number | undefined;
  pulls: ReadonlyMap<number, string> | undefined;
}

export interface CandidateMemory {
  readonly deferrals: Map<number, Deferral>;
  readonly said: Set<string>;
  readonly owedNotes: Map<number, OwedNote>;
  readonly refusals: Map<string, Refusal>;
  readonly queued: Map<number, QueuedWait>;
  readonly skipSaid: Set<string>;
  readonly idleSeen: Set<string>;
  readonly tally: Map<string, Map<SkipCode, number>>;
  readonly passes: Map<string, SlotPass>;
  readonly issueStageChecks: Map<number, { readonly key: string; readonly at: number }>;
  readonly stageSeen: Set<string>;
  readonly stageFailed: Map<string, StageFailure>;
  readonly rebuild: { at: number };
  readonly decideGap: DecideGapMemory;
  readonly own: { untrusted: boolean };
  readonly startLast: { at: number | undefined };
  readonly mainHead: MainHeadMemory;
  readonly stall: StallMemory;
  readonly ownerWaits: OwnerWaitsMemory;
  readonly prLines: PrLinesMemory;
  readonly peers: Peers;
}

export interface CandidatePorts extends PendingPorts {
  readonly source: BoardSource;
  readonly policy: VendorPolicy;
  readonly limits: Limits;
  readonly limitsText: string;
  readonly first: readonly number[];
  readonly once: boolean;
  readonly states?: readonly string[];
  readonly seats?: readonly SeatLine[];
  readonly slotStates?: (slot: string) => readonly string[] | undefined;
  readonly noDecision?: readonly string[];
  readonly unstaffedMinutes?: number;
  readonly flow?: FlowConfig;
  readonly stall?: StallConfig;
  readonly stageViews?: StageViewsConfig;
  readonly prLines?: PrLinesConfig;
  readonly freshReads?: number;
  readonly findPull?: boolean;
  readonly warmWidth?: number;
  readonly stopOnLimit?: boolean;
  readonly writeWidth?: number;
  readonly laneWaitMs?: number;
  readonly shareNewWork?: boolean;
  readonly listSlots?: boolean;
  readonly claimChecks?: ClaimChecksConfig;
  readonly mergeQueue?: Pick<MergeQueuePort, 'queueState'>;
  readonly queueWaitMs?: number;
  readonly startRefusal?: (state: string) => Op<string | undefined>;
  readonly memory: CandidateMemory;
  readonly startFinding: {
    readonly at: () => number | undefined;
    readonly set: (at: number | undefined) => void;
  };
}

export function createCandidateMemory(): CandidateMemory {
  return {
    deferrals: new Map(),
    said: new Set(),
    owedNotes: new Map(),
    refusals: new Map(),
    queued: new Map(),
    skipSaid: new Set(),
    idleSeen: new Set(),
    tally: new Map(),
    passes: new Map(),
    issueStageChecks: new Map(),
    stageSeen: new Set(),
    stageFailed: new Map(),
    rebuild: { at: 0 },
    decideGap: { last: undefined },
    own: { untrusted: false },
    startLast: { at: undefined },
    mainHead: { at: 0, read: undefined },
    stall: { idleSince: undefined, said: undefined },
    ownerWaits: { said: undefined },
    prLines: { at: undefined, pulls: undefined },
    peers: new Map(),
  };
}
