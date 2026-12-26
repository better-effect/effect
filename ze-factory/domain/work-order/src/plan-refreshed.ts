import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Claimed } from '@better-effect/zf-claims';
import { insideBy } from '@better-effect/zf-model';
import type { ItemSnapshot, OpMeter, OrderEntry, StateError } from '@better-effect/zf-model';
import { stageSinceOf } from '@better-effect/zf-process-rules';
import type { Marker } from '@better-effect/zf-process-rules';
import type { Prepared } from './prepared.ts';
import type { NoModelRoute } from './route.ts';

export const REVIEW_BY_CONCLUSION = 'routes/in-plan-review-by-conclusion.md';

export interface PlanRefreshAsk {
  readonly claimed: Claimed;
  readonly body: string;
  readonly markers: readonly Marker[];
}

export type PlanRefreshed =
  | { readonly kind: 'kept' }
  | { readonly kind: 'moved'; readonly body: string }
  | { readonly kind: 'returned'; readonly result: NoModelRoute };

export type RefreshPlan = (ask: PlanRefreshAsk) => Op<PlanRefreshed, StateError>;

export type Refreshed =
  | { readonly kind: 'go'; readonly snapshot: ItemSnapshot }
  | { readonly kind: 'end'; readonly end: Prepared };

export function refreshedOf(
  context: { readonly refreshPlan?: RefreshPlan; readonly meter?: OpMeter | undefined },
  input: {
    readonly claimed: Claimed;
    readonly snapshot: ItemSnapshot;
    readonly markers: readonly Marker[];
    readonly entry: OrderEntry;
  },
): Op<Refreshed, StateError> {
  return op<{ errors: StateError }>('order-plan-refresh')(async (ctx) => {
    const { claimed, snapshot, markers, entry } = input;
    const { refreshPlan, meter } = context;
    if (refreshPlan === undefined || !entry.path.endsWith(REVIEW_BY_CONCLUSION)) {
      return { kind: 'go', snapshot };
    }
    const { issue } = snapshot;
    const refreshed = await ctx.use(
      insideBy(meter, 'order:plan-refresh', refreshPlan({ claimed, body: issue.body, markers })),
    );
    if (refreshed.kind === 'returned') {
      const { result } = refreshed;
      return {
        kind: 'end',
        end: { kind: 'no-model', result, stageSince: stageSinceOf(markers) ?? null },
      };
    }
    return refreshed.kind === 'kept'
      ? { kind: 'go', snapshot }
      : { kind: 'go', snapshot: { ...snapshot, issue: { ...issue, body: refreshed.body } } };
  });
}
