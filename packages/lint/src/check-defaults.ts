export interface CheckDefaults {
  readonly agentBatchSize: number;
  readonly duplicateMinTokens: number;
  readonly duplicateMinLines: number;
}

export const CHECK_DEFAULTS: CheckDefaults = Object.freeze({
  agentBatchSize: 10,
  duplicateMinTokens: 50,
  duplicateMinLines: 5,
});
