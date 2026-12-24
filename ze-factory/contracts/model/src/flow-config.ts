export interface FlowConfig {
  readonly maxOpenPrs: number;
  readonly softOpenPrs: number;
  readonly planBuffer: number;
}

export const DEFAULT_FLOW: FlowConfig = Object.freeze({
  maxOpenPrs: 0,
  softOpenPrs: 0,
  planBuffer: 0,
});
