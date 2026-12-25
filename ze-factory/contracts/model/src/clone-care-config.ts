export interface CloneCareConfig {
  readonly everyHours: number;
  readonly mergedBranches: readonly string[];
  readonly mergedBranchDays: number;
}

export const DEFAULT_CLONE_CARE: CloneCareConfig = Object.freeze({
  everyHours: 0,
  mergedBranches: Object.freeze([]),
  mergedBranchDays: 7,
});
