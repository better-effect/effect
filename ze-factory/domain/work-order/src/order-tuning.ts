import type {
  Command,
  CommitAllowEntry,
  OrderSpeedConfig,
  RetryBudget,
  TrackerError,
  WorkOrder,
  WorkState,
} from '@better-effect/zf-model';
import type { PrepareTimes, TakeRoom } from '@better-effect/zf-worktrees';
import type { OrderKit } from './order-kit.ts';

export interface OrderTuning {
  readonly measureMs?: number;
  readonly limits?: WorkOrder['limits'];
  readonly prepare?: PrepareTimes;
  readonly roomPrepareStages?: readonly WorkState[];
  readonly frozenPaths?: readonly string[];
  readonly planBase?: Command;
  readonly publicEntries?: string;
  readonly publishPlanProof?: boolean;
  readonly planVocabulary?: boolean;
  readonly samePlanFiles?: boolean;
  readonly runTargets?: readonly string[];
  readonly mergeInRun?: boolean;
  readonly orderSpeed?: OrderSpeedConfig;
  readonly numberQuestions?: boolean;
  readonly sessionCheckCommand?: Command;
  readonly snapshotRetry?: SnapshotRetry;
  readonly takeRoom?: TakeRoom;
  readonly kit?: OrderKit;
  readonly topModels?: readonly string[];
  readonly commitAllow?: readonly CommitAllowEntry[];
}

export interface SnapshotRetry {
  readonly budgets: RetryBudget;
  readonly wait: (failure: TrackerError, attempt: number) => number;
}
