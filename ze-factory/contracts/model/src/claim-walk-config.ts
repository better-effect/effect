export interface ClaimWalkConfig {
  readonly freshReads: number;
  readonly queueWaitMinutes?: number;
  readonly findPull?: boolean;
}

export const DEFAULT_CLAIM_WALK: ClaimWalkConfig = Object.freeze({ freshReads: 40 });
