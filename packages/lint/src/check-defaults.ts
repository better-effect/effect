/** Named defaults of `better-effect check` (CC-15). */
export interface CheckDefaults {
  /** Findings printed by `check --agent` in one batch. */
  readonly agentBatchSize: number;
}

/** RED stub: the value is set in GREEN. */
export const CHECK_DEFAULTS: CheckDefaults = Object.freeze({ agentBatchSize: 0 });
