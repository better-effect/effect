export interface ClaimWalkConfig {
  readonly freshReads: number;
  readonly queueWaitMinutes?: number;
  readonly findPull?: boolean;
  readonly warmWidth?: number;
  readonly stopOnLimit?: boolean;
  readonly writeWidth?: number;
  readonly parallelClaims?: number;
  readonly laneWaitSeconds?: number;
  readonly shareNewWork?: boolean;
  readonly listSlots?: boolean;
}

export const DEFAULT_CLAIM_WALK: ClaimWalkConfig = Object.freeze({ freshReads: 40 });
