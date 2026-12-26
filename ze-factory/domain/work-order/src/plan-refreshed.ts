import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Claimed } from '@better-effect/zf-claims';
import { insideBy } from '@better-effect/zf-model';
import type { ItemSnapshot, OpMeter, OrderEntry, StateError } from '@better-effect/zf-model';
import { stageSinceOf } from '@better-effect/zf-process-rules';
import type { Marker } from '@better-effect/zf-process-rules';
import type { InputFile } from './inputs.ts';
import type { Prepared } from './prepared.ts';
import { input as inputFile } from './request-kinds.ts';
import type { NoModelRoute } from './route.ts';

export const REVIEW_BY_CONCLUSION = 'routes/in-plan-review-by-conclusion.md';

export const PLAN_REFRESH_INPUT = 'plan-refresh.md';
const REFRESH_WHAT =
  'What the runner did when main moved after the plan base: the changed files and the line numbers that the tool wrote. Check these files against the plan.';

export interface PlanRefreshAsk {
  readonly claimed: Claimed;
  readonly body: string;
  readonly markers: readonly Marker[];
}

export type PlanRefreshed =
  | { readonly kind: 'kept'; readonly report: string }
  | { readonly kind: 'moved'; readonly body: string; readonly report: string }
  | { readonly kind: 'returned'; readonly result: NoModelRoute };

export type RefreshPlan = (ask: PlanRefreshAsk) => Op<PlanRefreshed, StateError>;

export type Refreshed =
  | {
      readonly kind: 'go';
      readonly snapshot: ItemSnapshot;
      readonly refresh: InputFile | undefined;
    }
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
      return { kind: 'go', snapshot, refresh: undefined };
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
    const refresh = inputFile(PLAN_REFRESH_INPUT, REFRESH_WHAT, refreshed.report);
    const body = refreshed.kind === 'moved' ? refreshed.body : issue.body;
    return { kind: 'go', snapshot: { ...snapshot, issue: { ...issue, body } }, refresh };
  });
}
