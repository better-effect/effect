export type CallTime = readonly [kind: string, offsetMs: number, ms: number];

export interface CallBatch {
  readonly from: number;
  readonly calls: readonly CallTime[];
  readonly dropped: number;
}
export interface CallTimes {
  readonly drain: () => CallBatch | undefined;
  readonly inFlight: () => number;
}
