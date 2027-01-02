export interface CleanupConfig {
  readonly removeMerged: boolean;
}

export const DEFAULT_CLEANUP: CleanupConfig = Object.freeze({ removeMerged: true });
