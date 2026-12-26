export interface CodeReviewConfig {
  readonly redChecks: 'runner' | 'session';
}

export const DEFAULT_CODE_REVIEW: CodeReviewConfig = Object.freeze({ redChecks: 'session' });
