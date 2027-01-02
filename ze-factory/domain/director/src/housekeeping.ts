export const HOUSEKEEPING_EVERY_MS = 600_000;
export const HOUSEKEEPING_FULL_MS = 3_600_000;
export const NEW_WORKTREE_MS = 3_600_000;
export const CLEANUP_KEPT_RECHECK_MS = 21_600_000;
export const DAY_MS = 86_400_000;
export const GB = 2 ** 30;

export interface PruneCounts {
  readonly worktrees: number;
  readonly scratch: number;
}
export interface BranchCounts {
  readonly all: number;
  readonly merged: number;
}
export interface HousekeepingReport {
  readonly full: boolean;
  readonly diskLow: boolean;
  readonly runFoldersRemoved: number;
  readonly worktreesRemoved: number;
  readonly scratchRemoved: number;
  readonly branches: BranchCounts | undefined;
  readonly freeGb: number | undefined;
  readonly failed: readonly string[];
  readonly problems?: Readonly<Record<string, string>>;
  readonly ms: number;
  readonly steps: Readonly<Record<string, number>>;
}
export interface WorktreeAge {
  readonly path: string;
  readonly changedAt: number | undefined;
}
export interface KeepInput {
  readonly roots: readonly string[];
  readonly scratchMarks: readonly string[];
  readonly now: number;
  readonly scratchKeepDays: number;
}

export function fullDue(fullAt: number | undefined, now: number): boolean {
  return fullAt === undefined || now - fullAt >= HOUSEKEEPING_FULL_MS;
}

function inside(path: string, roots: readonly string[]): boolean {
  return roots.some((root) => path.startsWith(`${root}/`));
}

function isScratch(path: string, marks: readonly string[]): boolean {
  return marks.some((mark) => path.includes(mark));
}

export function recentWorktrees(
  worktrees: readonly WorktreeAge[],
  input: KeepInput,
): ReadonlySet<string> {
  const keep = new Set<string>();
  for (const each of worktrees) {
    if (each.changedAt === undefined || !inside(each.path, input.roots)) continue;
    const window = isScratch(each.path, input.scratchMarks)
      ? input.scratchKeepDays * DAY_MS
      : NEW_WORKTREE_MS;
    if (input.now - each.changedAt < window) keep.add(each.path);
  }
  return keep;
}

export function bytesToGb(bytes: number): number {
  return Math.floor(bytes / GB);
}
