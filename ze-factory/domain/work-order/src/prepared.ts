import type { WorkOrder, WorktreeRecord } from '@better-effect/zf-model';
import type { NoModelRoute } from './route.ts';

export type Prepared =
  | {
      readonly kind: 'ordered';
      readonly order: WorkOrder;
      readonly targetBranch: string;
      readonly step: string;
      readonly note: string | undefined;
      readonly stageSince: string | null;
    }
  | {
      readonly kind: 'no-model';
      readonly result: NoModelRoute;
      readonly stageSince: string | null;
    }
  | {
      readonly kind: 'failed';
      readonly cause: string;
      readonly detail: string;
      readonly worktree: WorktreeRecord | undefined;
    }
  | { readonly kind: 'stopped'; readonly worktree: WorktreeRecord | undefined };

export function failed(
  cause: string,
  detail: string,
  worktree: WorktreeRecord | undefined,
): Prepared {
  return { kind: 'failed', cause, detail, worktree };
}
