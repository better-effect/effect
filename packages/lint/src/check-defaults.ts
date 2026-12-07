/** Named defaults of `better-effect check` (CC-15). */
export interface CheckDefaults {
  /** Findings printed by `check --format=agent` in one batch. */
  readonly agentBatchSize: number;
  /** Smallest repeated block, in tokens, that the duplicate scan reports (step 5a). */
  readonly duplicateMinTokens: number;
  /** Smallest repeated block, in lines, that the duplicate scan reports (step 5a). */
  readonly duplicateMinLines: number;
}

export const CHECK_DEFAULTS: CheckDefaults = Object.freeze({
  agentBatchSize: 10,
  duplicateMinTokens: 50,
  duplicateMinLines: 5,
});
