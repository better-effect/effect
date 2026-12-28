export interface CleanupConfig {
  readonly removeMerged: boolean;
  readonly passSeconds?: number;
}

export const DEFAULT_CLEANUP: CleanupConfig = Object.freeze({ removeMerged: true });
