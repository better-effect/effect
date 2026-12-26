export interface PlanReviewConfig {
  readonly movedBase: 'runner' | 'session';
}

export const DEFAULT_PLAN_REVIEW: PlanReviewConfig = Object.freeze({ movedBase: 'session' });
