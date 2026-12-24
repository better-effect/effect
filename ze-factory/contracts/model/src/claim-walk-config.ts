export interface ClaimWalkConfig {
  readonly freshReads: number;
}

export const DEFAULT_CLAIM_WALK: ClaimWalkConfig = Object.freeze({ freshReads: 40 });
