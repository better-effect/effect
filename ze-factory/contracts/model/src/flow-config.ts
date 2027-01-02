export interface FlowConfig {
  readonly maxOpenPrs: number;
  readonly softOpenPrs: number;
  readonly planBuffer: number;
  readonly readyPlansPerPriority?: number;
  readonly latestFirst?: boolean;
  readonly startedFirst?: boolean;
}

export const DEFAULT_READY_PLANS = 5;

export const DEFAULT_FLOW: FlowConfig = Object.freeze({
  maxOpenPrs: 0,
  softOpenPrs: 0,
  planBuffer: 0,
});
