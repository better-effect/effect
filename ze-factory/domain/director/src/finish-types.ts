import type { Op } from '@better-effect/kernel';
import type {
  FollowUp,
  OffPath,
  OrderInput,
  ResultEffect,
  ResultRequest,
  Usage,
  WorkOrder,
} from '@better-effect/zf-model/internal/documents.ts';
import type { EffectDeps } from '@better-effect/zf-effects/internal/effect-types.ts';
import type { StateError, TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { GateCommands } from '@better-effect/zf-gates/internal/gates.ts';
import type { DeniedVariables } from '@better-effect/zf-model/internal/guarded-env.ts';
import type {
  Command,
  FailureClass,
  Outcome,
  ReleaseReason,
  RunRecord,
} from '@better-effect/zf-model/internal/model.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { CorePort } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import type { BeatHandle, Claimed } from '@better-effect/zf-claims/internal/claim-types.ts';
import type { RunSummary } from './steps.ts';

export type Stopping = 'none' | 'drain' | 'now';
export interface MadeResult {
  readonly outcome: 'completed' | 'handed-off' | 'blocked';
  readonly releaseReason: ReleaseReason;
  readonly effects: readonly ResultEffect[];
  readonly routeLine: string;
  readonly read: readonly string[];
}
export interface FinishRequest {
  readonly slot: string;
  readonly from: 'result' | 'made' | 'release';
  readonly outcome?: 'failed' | 'ownership-lost';
  readonly cause?: string;
  readonly made?: MadeResult;
  readonly keepWorktree?: boolean;
  readonly stopping: Stopping;
  readonly traceExtra?: readonly string[];
}
export type FinishResult =
  | {
      readonly kind: 'finished';
      readonly summary: RunSummary;
      readonly clearProof: string;
      readonly runDir: string;
      readonly fatal: FailureClass | undefined;
    }
  | { readonly kind: 'follow-up'; readonly followUp: FollowUp }
  | {
      readonly kind: 'needs-input';
      readonly requests: readonly ResultRequest[];
      readonly pickPosted: boolean;
    }
  | { readonly kind: 'continued'; readonly claimed: Claimed; readonly summary: RunSummary }
  | { readonly kind: 'wait'; readonly why: string }
  | { readonly kind: 'busy' }
  | { readonly kind: 'no-run' };
export interface FinishDeps extends Omit<EffectDeps, 'release' | 'beatNow'> {
  readonly exec: Exec;
  readonly denied: DeniedVariables;
  readonly core: Pick<CorePort, 'label'>;
  readonly beatOf: (slot: string) => BeatHandle | undefined;
  readonly followUp: (input: {
    readonly slot: string;
    readonly kind: 'gate' | 'refused';
    readonly lines: readonly string[];
    readonly files: readonly OrderInput[];
    readonly effectsDone: number;
  }) => Op<FollowUp, StateError>;
  readonly usageOf: (run: RunRecord) => Op<Usage>;
  readonly continuePaused: (slot: string) => Op<Claimed, StateError>;
  readonly readText: (file: string) => Op<string | undefined, StateError>;
  readonly running: Set<string>;
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly cooldownMs: number;
  readonly stopped: (slot: string) => boolean;
  readonly commands: GateCommands;
  readonly selfCheckCommand: Command;
  readonly processFolder: string;
  readonly token: () => Op<string, TrackerError>;
}
export interface Ending {
  readonly outcome: Outcome;
  readonly releaseReason: ReleaseReason | undefined;
  readonly cause: string | undefined;
  readonly routeLine: string | undefined;
  readonly made: boolean;
  readonly noWrite: boolean;
  readonly kept: boolean;
  readonly moved: boolean;
  readonly retry: string | undefined;
  readonly stop: string | undefined;
  readonly reason: string | undefined;
  readonly extra: readonly string[];
  readonly keepWorktree: boolean;
  readonly read: readonly string[];
  readonly offPath: readonly OffPath[];
}
export interface Work {
  readonly d: FinishDeps;
  readonly r: FinishRequest;
  readonly order: WorkOrder | undefined;
}
