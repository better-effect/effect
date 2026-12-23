import type { WorkOrder } from '@better-effect/zf-model';
import type { PrepareTimes } from '@better-effect/zf-worktrees';

export interface OrderTuning {
  readonly measureMs?: number;
  readonly limits?: WorkOrder['limits'];
  readonly prepare?: PrepareTimes;
}
