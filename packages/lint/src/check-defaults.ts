export interface CheckDefaults {
  readonly agentBatchSize: number;
  readonly duplicateMinTokens: number;
  readonly duplicateMinLines: number;
}

/**
 * The default limits of `better-effect check`.
 *
 * @see https://better-effect.dev/api/lint/CHECK_DEFAULTS
 */
export const CHECK_DEFAULTS: CheckDefaults = Object.freeze({
  agentBatchSize: 10,
  duplicateMinTokens: 50,
  duplicateMinLines: 5,
});
