import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';

export const GIT_NO_HOOKS: readonly string[] = Object.freeze(['-c', 'core.hooksPath=/dev/null']);
export const GIT_NO_FSMONITOR: readonly string[] = Object.freeze(['-c', 'core.fsmonitor=false']);

export const CLAIM_REF_UNCLEAR = 'claim-ref-unclear';

export interface RemoteRefMake {
  readonly ref: string;
  readonly sha: string;
}
export interface RemoteRefDrop {
  readonly ref: string;
  readonly sha: string | undefined;
}
export interface LocalBranch {
  readonly sha: string;
  readonly ownCommits: number;
  readonly checkedOutAt: string | undefined;
}
export interface WorktreeEntry {
  readonly path: string;
  readonly head: string;
  readonly branch: string | undefined;
}
export interface ProcessEntry {
  readonly pid: number;
  readonly command: string;
}
export type WorktreeAdd =
  | {
      readonly kind: 'new-branch';
      readonly path: string;
      readonly branch: string;
      readonly base: string;
    }
  | { readonly kind: 'branch'; readonly path: string; readonly branch: string }
  | { readonly kind: 'detached'; readonly path: string; readonly commitish: string };
export type MergeMode = 'ff-only' | 'no-commit-no-ff';
export interface ConfigFinding {
  readonly scope: 'local' | 'worktree';
  readonly key: string;
}
export interface ShaPush {
  readonly sha: string;
  readonly branch: string;
  readonly adopted?: string;
}
export type MergeCheck =
  | { readonly kind: 'clean'; readonly tree: string }
  | { readonly kind: 'conflict'; readonly tree: string; readonly files: readonly string[] };
export interface CommitRange {
  readonly include: string;
  readonly exclude: readonly string[];
  readonly noMerges: boolean;
  readonly since?: string;
}
export interface MergedCommit {
  readonly sha: string;
  readonly conflicts: readonly string[];
}
export interface TreeCommitAsk {
  readonly ours: string;
  readonly theirs?: string;
  readonly patch?: string;
  readonly message: string;
}
export type TreeCommit =
  | {
      readonly kind: 'made';
      readonly sha: string;
      readonly ours: string;
      readonly theirs: string | undefined;
    }
  | { readonly kind: 'conflict'; readonly files: readonly string[] }
  | { readonly kind: 'refused'; readonly why: string };
export interface KeptFile {
  readonly path: string;
  readonly text: string;
}
export interface KeptCommitAsk {
  readonly tree: string;
  readonly parents: readonly string[];
  readonly files: readonly KeptFile[];
  readonly message: string;
}
export interface CommitFacts {
  readonly sha: string;
  readonly tree: string;
  readonly parents: readonly string[];
  readonly message: string;
}
export interface BranchCount {
  readonly all: number;
  readonly merged: number;
}
export interface MergedBranches {
  readonly patterns: readonly string[];
  readonly mergedInto: string;
  readonly before: number;
  readonly keep: readonly string[];
}
export interface RemovedBranch {
  readonly branch: string;
  readonly sha: string;
}
export interface ChangedPath {
  readonly path: string;
  readonly regular: boolean;
}
type PatchWhitespace = 'error' | 'nowarn';

export interface GitPort {
  readonly testHistory: (
    sha: string,
    since: string,
  ) => Op<{ readonly patch: string; readonly lines: string }, GitError>;
  commonDir: (cwd: string) => Op<string, GitError>;
  fetch: (refspec?: string) => Op<void, GitError>;
  status: (cwd: string) => Op<readonly string[], GitError>;
  ignored: (cwd: string) => Op<readonly string[], GitError>;
  strayStatus: (cwd: string) => Op<string, GitError>;
  ignoredIn: (
    cwd: string,
    paths: readonly string[],
    folded?: boolean,
  ) => Op<readonly string[], GitError>;
  diffCached: (cwd: string, paths?: readonly string[]) => Op<string, GitError>;
  diffWorking: (cwd: string, paths?: readonly string[]) => Op<string, GitError>;
  operationIn: (cwd: string) => Op<string | undefined, GitError>;
  adminDir: (folder: string) => Op<string | undefined, GitError>;
  adminDirs: () => Op<ReadonlyMap<string, string>, GitError>;
  stageCopy: (cwd: string) => Op<string, GitError>;
  dropStage: (index: string) => Op<void, GitError>;
  diffCachedRaw: (cwd: string, index?: string) => Op<string, GitError>;
  indexEntries: (cwd: string, index?: string) => Op<string, GitError>;
  indexTags: (cwd: string) => Op<string, GitError>;
  hashFiles: (cwd: string, files: readonly string[]) => Op<readonly string[], GitError>;
  nestedGitPaths: (cwd: string) => Op<readonly string[], GitError>;
  checkAttributes: (
    cwd: string,
    paths: readonly string[],
    source?: string,
    names?: readonly string[],
  ) => Op<string, GitError>;
  configValue: (cwd: string, key: string) => Op<string | undefined, GitError>;
  writePatch: (cwd: string, index: string) => Op<string, GitError>;
  checkPatchApplied: (cwd: string, file: string, index: string) => Op<void, GitError>;
  placePatch: (from: string, to: string) => Op<string, GitError>;
  dropPatch: (file: string, token: string) => Op<void, GitError>;
  readGitFile: (cwd: string, name: string) => Op<string | undefined, GitError>;
  writeGitFile: (cwd: string, name: string, text: string) => Op<void, GitError>;
  restorePaths: (cwd: string, paths: readonly string[]) => Op<void, GitError>;
  applyPatch: (
    cwd: string,
    patch: string,
    reverse?: boolean,
    whitespace?: PatchWhitespace,
  ) => Op<void, GitError>;
  commitStaged: (cwd: string, message: string) => Op<void, GitError>;
  changedPaths: (cwd: string) => Op<readonly ChangedPath[], GitError>;
  stagedPaths: (cwd: string) => Op<readonly ChangedPath[], GitError>;
  stagePaths: (cwd: string, paths: readonly string[]) => Op<void, GitError>;
  restoreUnstaged: (cwd: string, paths: readonly string[]) => Op<void, GitError>;
  removePaths: (cwd: string, paths: readonly string[]) => Op<void, GitError>;
  head: (cwd: string) => Op<string, GitError>;
  checkoutDetached: (cwd: string, sha: string) => Op<void, GitError>;
  checkoutBranch: (cwd: string, branch: string, base?: string) => Op<void, GitError>;
  standOn: (ref: string) => Op<string, GitError>;
  revParse: (ref: string, cwd?: string) => Op<string | undefined, GitError>;
  mergeBase: (cwd: string, ref: string) => Op<string | undefined, GitError>;
  archiveSnapshot: (revision: string, target: string) => Op<string, GitError>;
  showFile: (ref: string, path: string) => Op<string | undefined, GitError>;
  changedFiles: (
    from: string,
    to: string,
    paths: readonly string[],
  ) => Op<readonly string[], GitError>;
  diff: (cwd: string, range: string, namesOnly: boolean) => Op<string, GitError>;
  remoteHead: (branch: string) => Op<string | undefined, GitError>;
  remoteRefs: (pattern: string) => Op<readonly string[], GitError>;
  createRemoteRef: (make: RemoteRefMake) => Op<'created' | 'exists', GitError>;
  deleteRemoteRef: (drop: RemoteRefDrop) => Op<'deleted' | 'gone' | 'moved', GitError>;
  localBranch: (branch: string) => Op<LocalBranch | undefined, GitError>;
  worktrees: () => Op<readonly WorktreeEntry[], GitError>;
  addWorktree: (input: WorktreeAdd) => Op<void, GitError>;
  markWorktree: (path: string, runId: string, instance: string) => Op<void, GitError>;
  readWorktreeMark: (path: string) => Op<string | undefined, GitError>;
  readWorktreeInstance: (path: string) => Op<string | undefined, GitError>;
  processesIn: (path: string) => Op<readonly ProcessEntry[], GitError>;
  workedFolders: () => Op<(path: string) => boolean, GitError>;
  removeWorktree: (path: string, force: boolean) => Op<void, GitError>;
  moveWorktree: (from: string, to: string) => Op<void, GitError>;
  merge: (cwd: string, ref: string, mode: MergeMode) => Op<'merged' | 'conflict', GitError>;
  countCommits: (cwd: string, range: string) => Op<number, GitError>;
  ownCommits: (cwd: string, base: string) => Op<readonly string[], GitError>;
  log: (cwd: string, range: string) => Op<readonly string[], GitError>;
  configFindings: (cwd: string) => Op<readonly ConfigFinding[], GitError>;
  pushSha: (push: ShaPush) => Op<void, GitError>;
  mergeCheck: (ours: string, theirs: string) => Op<MergeCheck, GitError>;
  listCommits: (cwd: string, range: CommitRange) => Op<readonly string[], GitError>;
  parentsOf: (cwd: string, sha: string) => Op<readonly string[], GitError>;
  branchCount: (pattern: string, mergedInto: string) => Op<BranchCount, GitError>;
  maintain: () => Op<void, GitError>;
  removeMergedBranches: (ask: MergedBranches) => Op<readonly RemovedBranch[], GitError>;
  snapshotCommit: (cwd: string, message: string) => Op<CommitFacts, GitError>;
  commitFacts: (cwd: string, sha: string) => Op<CommitFacts, GitError>;
  treeCommit: (ask: TreeCommitAsk) => Op<TreeCommit, GitError>;
  keptCommit: (ask: KeptCommitAsk) => Op<string, GitError>;
  mergedCommit: (ours: string, theirs: string, message: string) => Op<MergedCommit, GitError>;
}
