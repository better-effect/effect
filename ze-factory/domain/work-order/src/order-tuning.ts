import type { Command, OrderSpeedConfig, WorkOrder, WorkState } from '@better-effect/zf-model';
import type { PrepareTimes } from '@better-effect/zf-worktrees';

export interface OrderTuning {
  readonly measureMs?: number;
  readonly limits?: WorkOrder['limits'];
  readonly prepare?: PrepareTimes;
  readonly roomPrepareStages?: readonly WorkState[];
  readonly planBase?: Command;
  readonly orderSpeed?: OrderSpeedConfig;
}
