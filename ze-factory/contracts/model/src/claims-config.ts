export type ClaimRefsBy = 'api' | 'git';

export interface ClaimsConfig {
  readonly refsBy: ClaimRefsBy;
}

export const DEFAULT_CLAIMS: ClaimsConfig = Object.freeze({ refsBy: 'api' });
