export interface PlanReviewConfig {
  readonly movedBase: 'runner' | 'session';
  readonly baseReturns: number;
}

export const DEFAULT_PLAN_REVIEW: PlanReviewConfig = Object.freeze({
  movedBase: 'session',
  baseReturns: 2,
});
