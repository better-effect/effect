import type { Clock, Op } from '@better-effect/kernel';
import type {
  ResultEffect,
  ResultFile,
  WorkOrder,
} from '@better-effect/zf-model/internal/documents.ts';
import type {
  ExecError,
  GitError,
  StateError,
  TrackerError,
} from '@better-effect/zf-model/internal/errors.ts';
import type { AttemptLedger } from '@better-effect/zf-ports/internal/attempts-port.ts';
import type { ReleasePlan, TransitionTable } from './transitions.ts';
import type {
  Environment,
  FailureClass,
  Independence,
  RetryBudget,
  RunRecord,
  WorkState,
} from '@better-effect/zf-model/internal/model.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';
import type { Log } from '@better-effect/zf-ports/internal/log.ts';
import type { RunFolderPort } from '@better-effect/zf-ports/internal/files.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import type { ItemSnapshot } from '@better-effect/zf-model/internal/documents.ts';
import type { LedgerRefs } from './effect-placeholders.ts';
import type { StateCell } from '@better-effect/zf-state/internal/state-cell.ts';

export type ReleaseOutcome = 'released' | 'already' | 'lost' | 'not-clean' | 'unknown';
export type WriteFailure = TrackerError | GitError | ExecError;
export interface Eligibility {
  readonly answer: 'yes' | 'no' | 'unknown';
  readonly independence: Independence | null;
}
export interface EffectDeps {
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
}
export interface EffectInput {
  readonly slot: string;
  readonly run: RunRecord;
  readonly order: WorkOrder;
  readonly result: ResultFile;
  readonly plan: ReleasePlan;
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
    };
export type EffectOf<K extends ResultEffect['kind']> = ResultEffect & { readonly kind: K };
export type { FailureClass };

export interface WriteJob {
  readonly d: EffectDeps;
  readonly i: EffectInput;
  readonly index: number;
  readonly effect: ResultEffect;
  readonly body: string;
  readonly refs: LedgerRefs;
  readonly pull: number | undefined;
  readonly prHead: string | undefined;
}
