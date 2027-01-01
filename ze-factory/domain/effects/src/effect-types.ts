import type { Clock, Op } from '@better-effect/kernel';
import type {
  ResultEffect,
  ResultFile,
  WorkOrder,
  ExecError,
  GitError,
  StateError,
  TrackerError,
  Environment,
  FailureClass,
  Independence,
  PullSnapshot,
  RetryBudget,
  RunRecord,
  WorkState,
  ItemSnapshot,
  OpMeter,
} from '@better-effect/zf-model';
import type {
  AttemptLedger,
  GitPort,
  Log,
  OwnerProof,
  OwnerStanding,
  RunFolderPort,
  TrackerPort,
} from '@better-effect/zf-ports';
import type { TransitionTable } from '@better-effect/zf-process-rules';
import type { ReleasePlan } from './transitions.ts';
import type { LedgerRefs } from './effect-placeholders.ts';
import type { StateCell } from '@better-effect/zf-state';

export interface ReleaseLimited {
  readonly retryAfterMs: number | undefined;
}
export type ReleaseOutcome =
  | 'released'
  | 'already'
  | 'lost'
  | 'not-clean'
  | 'unknown'
  | ReleaseLimited;
export type WriteFailure = TrackerError | GitError | ExecError;
export interface Eligibility {
  readonly answer: 'yes' | 'no' | 'unknown';
  readonly independence: Independence | null;
}
export interface EffectDeps {
  readonly classifyFrom?: number | undefined;
  readonly tracker: TrackerPort;
  readonly git: GitPort;
  readonly files: RunFolderPort;
  readonly attempts: AttemptLedger;
  readonly clock: Clock;
  readonly log: Log;
  readonly state: StateCell;
  readonly budgets: RetryBudget;
  readonly table: TransitionTable;
  readonly repository: string;
  readonly env: Environment;
  readonly login: string;
  readonly breakerMs: number;
  readonly wait: (failure: TrackerError, attempt: number) => number;
  readonly eligibility: (snapshot: ItemSnapshot, order: WorkOrder) => Eligibility;
  readonly release: (reason: NonNullable<ReleasePlan['reason']>) => Op<ReleaseOutcome, StateError>;
  readonly beatNow: () => Op<unknown>;
  readonly meter?: OpMeter | undefined;
  readonly carryFacts?: boolean;
  readonly proof?: (() => OwnerProof | undefined) | undefined;
  readonly standing?: (() => OwnerStanding | undefined) | undefined;
  readonly scratchBases?: (run: RunRecord) => Op<readonly string[]>;
  readonly sawPull?: ((pull: PullSnapshot) => void) | undefined;
  readonly checkAsker?: boolean;
}
export type PushPlan =
  | { readonly kind: 'gated'; readonly sha: string }
  | { readonly kind: 'nothing-to-push' };
export interface EffectInput {
  readonly slot: string;
  readonly run: RunRecord;
  readonly order: WorkOrder;
  readonly result: ResultFile;
  readonly plan: ReleasePlan;
  readonly push?: PushPlan;
}
export type EffectEnd =
  | { readonly kind: 'done'; readonly effectsDone: number; readonly released: boolean }
  | { readonly kind: 'refused'; readonly index: number; readonly why: string }
  | {
      readonly kind: 'ownership-lost';
      readonly index: number;
      readonly holderState: WorkState | undefined;
    }
  | {
      readonly kind: 'failed' | 'failed-no-write' | 'blocked' | 'kept';
      readonly index: number;
      readonly cause: string;
      readonly retry: string | undefined;
      readonly stop: string | undefined;
      readonly detail?: string;
      readonly retryAfterMs?: number | undefined;
    };
export type EffectOf<K extends ResultEffect['kind']> = ResultEffect & { readonly kind: K };
export type { FailureClass };

export interface Backed {
  done: boolean;
  proof?: OwnerProof | undefined;
  verifiedAt?: number | undefined;
}

export interface WriteJob {
  readonly d: EffectDeps;
  readonly i: EffectInput;
  readonly index: number;
  readonly effect: ResultEffect;
  readonly body: string;
  readonly refs: LedgerRefs;
  readonly pull: number | undefined;
  readonly prHead: string | undefined;
  readonly rerunHead?: string | undefined;
  readonly claimAt?: string | undefined;
  readonly signed?: readonly string[] | undefined;
  readonly backed?: Backed | undefined;
  readonly swept?: boolean;
}
