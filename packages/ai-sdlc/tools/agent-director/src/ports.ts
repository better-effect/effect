import type { Op } from '@better-effect/kernel';
import type { Blocker } from '@better-effect/tools-pick';
import type {
  IssueRef,
  IssueSnapshot,
  PullSnapshot,
  QueueState,
  TrackerComment,
} from './documents.ts';
import type {
  ExecError,
  CoreError,
  GitError,
  HerdrError,
  PromptError,
  StateError,
  TrackerError,
} from './errors.ts';
import type {
  Answer,
  AgentStatus,
  DirectorState,
  Environment,
  HarnessKind,
  HerdrPlace,
  JSONValue,
  LoginKind,
  TerminalPlace,
} from './model.ts';

export interface Workspace {
  readonly workspaceId: string;
  readonly label: string;
  readonly rootPaneId: string | undefined;
  readonly cwd: string;
}
export interface Integration {
  readonly kind: string;
  readonly installed: boolean;
  readonly outdated: boolean;
}
export interface Agent {
  readonly name: string;
  readonly paneId: string;
  readonly kind: string;
  readonly status: AgentStatus;
  readonly sessionRef: string | undefined;
  readonly completionSeq: number | undefined;
}
export interface CoreAgent {
  readonly name: string;
  readonly address: string;
  readonly kind: string;
  readonly status: AgentStatus;
  readonly turn: number;
}
export interface TerminalRow {
  readonly name: string;
  readonly address: string;
  readonly ours: boolean;
  readonly slot: string | undefined;
  readonly agent: CoreAgent | undefined;
}
export interface CoreContract {
  readonly methods: readonly string[];
  readonly generation: number | undefined;
  readonly doc: unknown;
}
export interface CorePort {
  version: () => Op<string, CoreError>;
  answers: () => Op<boolean, CoreError>;
  coreID: () => Op<string | undefined, CoreError>;
  contract: () => Op<CoreContract, CoreError>;
  terminals: () => Op<readonly TerminalRow[], CoreError>;
  open: (input: {
    readonly name: string;
    readonly cwd: string;
    readonly shell: string;
    readonly where: string;
  }) => Op<TerminalPlace, CoreError>;
  label: (name: string, labels: Readonly<Record<string, string>>) => Op<void, CoreError>;
  send: (name: string, text: string) => Op<void, CoreError>;
  keys: (name: string, keys: readonly string[]) => Op<void, CoreError>;
  foreground: (name: string) => Op<readonly string[] | undefined, CoreError>;
  agent: (name: string) => Op<CoreAgent | undefined, CoreError>;
  read: (name: string, lines?: number) => Op<string, CoreError>;
}
export type ScreenSource = 'visible' | 'recent-unwrapped';
export interface HerdrPort {
  version: () => Op<string, HerdrError>;
  serverRuns: () => Op<boolean, HerdrError>;
  serverID: () => Op<string | undefined, HerdrError>;
  schema: () => Op<unknown, HerdrError>;
  integrations: () => Op<readonly Integration[], HerdrError>;
  installIntegration: (kind: HarnessKind) => Op<void, HerdrError>;
  workspaces: () => Op<readonly Workspace[], HerdrError>;
  createWorkspace: (input: {
    readonly cwd: string;
    readonly label: string;
    readonly env: Readonly<Record<string, string>>;
  }) => Op<HerdrPlace, HerdrError>;
  closeWorkspace: (workspaceId: string) => Op<void, HerdrError>;
  renameWorkspace: (workspaceId: string, label: string) => Op<void, HerdrError>;
  runInPane: (paneId: string, command: string) => Op<void, HerdrError>;
  waitOutput: (paneId: string, text: string, timeout: number) => Op<void, HerdrError>;
  setToken: (paneId: string, name: string, value: string) => Op<void, HerdrError>;
  foreground: (paneId: string) => Op<readonly string[] | undefined, HerdrError>;
  agents: () => Op<readonly Agent[], HerdrError>;
  agent: (name: string) => Op<Agent | undefined, HerdrError>;
  startAgent: (input: {
    readonly name: string;
    readonly kind: HarnessKind;
    readonly paneId: string;
    readonly args: readonly string[];
    readonly timeout: number;
  }) => Op<Agent, HerdrError>;
  prompt: (name: string, text: string) => Op<void, HerdrError>;
  sendKeys: (name: string, keys: readonly string[]) => Op<void, HerdrError>;
  read: (name: string, source: ScreenSource, lines?: number) => Op<string, HerdrError>;
  notify: (title: string, body: string) => Op<void, HerdrError>;
}
export interface NewIssue {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
}
export interface TrackerPort {
  login: () => Op<string, TrackerError>;
  canWrite: () => Op<boolean, TrackerError>;
  issue: (n: number) => Op<IssueSnapshot, TrackerError>;
  comments: (n: number, since?: string) => Op<readonly TrackerComment[], TrackerError>;
  pull: (n: number) => Op<PullSnapshot, TrackerError>;
  pullComments: (pr: number) => Op<readonly TrackerComment[], TrackerError>;
  openPullOf: (branch: string) => Op<number | undefined, TrackerError>;
  queueState: (pr: number) => Op<QueueState, TrackerError>;
  dependencies: (n: number) => Op<readonly Blocker[], TrackerError>;
  claimRefs: () => Op<readonly string[], TrackerError>;
  createRef: (ref: string, sha: string) => Op<'created' | 'exists', TrackerError>;
  deleteRef: (ref: string) => Op<'deleted' | 'gone', TrackerError>;
  postComment: (
    n: number,
    body: string,
  ) => Op<{ readonly id: number; readonly url: string }, TrackerError>;
  editComment: (id: number, body: string) => Op<void, TrackerError>;
  deleteComment: (id: number) => Op<void, TrackerError>;
  assign: (n: number) => Op<void, TrackerError>;
  swapLabel: (n: number, from: string, to: string) => Op<void, TrackerError>;
  addLabel: (n: number, label: string) => Op<void, TrackerError>;
  removeLabel: (n: number, label: string) => Op<void, TrackerError>;
  editIssueBody: (n: number, body: string) => Op<void, TrackerError>;
  openPull: (input: {
    readonly branch: string;
    readonly title: string;
    readonly body: string;
    readonly draft: boolean;
  }) => Op<number, TrackerError>;
  markReady: (pr: number) => Op<void, TrackerError>;
  editPullBody: (pr: number, body: string) => Op<void, TrackerError>;
  postReview: (pr: number, reviewJson: string) => Op<void, TrackerError>;
  setVerdictStatus: (
    sha: string,
    state: 'success' | 'pending' | 'failure',
    description: string,
  ) => Op<void, TrackerError>;
  fileIssue: (
    input: NewIssue,
  ) => Op<{ readonly number: number; readonly restId: number }, TrackerError>;
  addSubIssue: (parent: number, childRestId: number) => Op<void, TrackerError>;
  addDependency: (n: number, blocker: number) => Op<'added' | 'exists' | 'cycle', TrackerError>;
  removeDependency: (n: number, blocker: number) => Op<void, TrackerError>;
  closeIssue: (
    n: number,
    reason: 'completed' | 'not planned',
    comment: string,
  ) => Op<void, TrackerError>;
  queuePull: (pr: number) => Op<void, TrackerError>;
  enqueuePull: (pr: number) => Op<void, TrackerError>;
  updateBranch: (pr: number) => Op<void, TrackerError>;
  rerunVerdict: (pr: number) => Op<void, TrackerError>;
  rerunFailedJobs: (runId: number) => Op<void, TrackerError>;
  dismissReview: (pr: number, review: number, message: string) => Op<void, TrackerError>;
  sweepLog: () => Op<{ readonly number: number } | undefined, TrackerError>;
  search: (query: string) => Op<readonly IssueRef[], TrackerError>;
  failedLog: (runId: number) => Op<string, TrackerError>;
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
export type MergeMode = 'ff-only' | 'no-edit' | 'no-commit-no-ff';
export interface GitPort {
  commonDir: (cwd: string) => Op<string, GitError>;
  fetch: (refspec?: string) => Op<void, GitError>;
  status: (cwd: string) => Op<readonly string[], GitError>;
  head: (cwd: string) => Op<string, GitError>;
  standOn: (ref: string) => Op<string, GitError>;
  revParse: (ref: string, cwd?: string) => Op<string | undefined, GitError>;
  showFile: (ref: string, path: string) => Op<string | undefined, GitError>;
  changedFiles: (
    from: string,
    to: string,
    paths: readonly string[],
  ) => Op<readonly string[], GitError>;
  diff: (cwd: string, range: string, namesOnly: boolean) => Op<string, GitError>;
  remoteHead: (branch: string) => Op<string | undefined, GitError>;
  localBranch: (branch: string) => Op<LocalBranch | undefined, GitError>;
  worktrees: () => Op<readonly WorktreeEntry[], GitError>;
  addWorktree: (input: WorktreeAdd) => Op<void, GitError>;
  markWorktree: (path: string, runId: string) => Op<void, GitError>;
  readWorktreeMark: (path: string) => Op<string | undefined, GitError>;
  processesIn: (path: string) => Op<readonly ProcessEntry[], GitError>;
  removeWorktree: (path: string, force: boolean) => Op<void, GitError>;
  merge: (cwd: string, ref: string, mode: MergeMode) => Op<'merged' | 'conflict', GitError>;
  abortMerge: (cwd: string) => Op<void, GitError>;
  countCommits: (cwd: string, range: string) => Op<number, GitError>;
  ownCommits: (cwd: string, base: string) => Op<readonly string[], GitError>;
  push: (cwd: string, refspec: string, env: Environment) => Op<string, GitError>;
}
export interface HarnessPort {
  readonly kind: HarnessKind;
  readonly command: string;
  readonly docs: string;
  readonly keyVariables: readonly string[];
  readonly clearCommand: string;
  readonly exitKeys: readonly (readonly string[])[];
  readonly verifiedWithHerdr: boolean;
  readonly herdrIntegration?: boolean;
  readonly modelProof: Readonly<RegExp> | undefined;
  installed: () => Op<string | undefined>;
  loginKind: () => Op<LoginKind>;
  models: () => Op<readonly string[]>;
  startArgs: (model: string, slot: string) => readonly string[];
  startEnv: (model: string) => Readonly<Record<string, string>>;
}
export interface ExecInput {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Environment;
  readonly timeout: number;
  readonly stdin?: string;
  readonly logFile?: string;
  readonly abort?: { readonly aborted: boolean };
}
export interface ExecOutput {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}
export type Exec = (input: ExecInput) => Op<ExecOutput, ExecError>;
export interface StateStore {
  read: () => Op<DirectorState | undefined, StateError>;
  write: (state: DirectorState) => Op<void, StateError>;
  lock: () => Op<'locked' | { readonly pid: number }, StateError>;
  holder: () => Op<number | undefined, StateError>;
  unlock: () => Op<void, StateError>;
}
export interface AnswerFile {
  read: () => Op<string | undefined, StateError>;
  write: (answer: Answer) => Op<void, StateError>;
}
export interface StopFilePort {
  read: () => Op<string | undefined, StateError>;
  write: (text: string) => Op<void, StateError>;
  remove: () => Op<void, StateError>;
}
export interface RunFolderPort {
  make: (runId: string) => Op<string, StateError>;
  write: (dir: string, name: string, text: string) => Op<void, StateError>;
  exists: (dir: string, name: string) => Op<boolean, StateError>;
  read: (dir: string, name: string) => Op<string | undefined, StateError>;
  remove: (dir: string) => Op<void, StateError>;
  append: (dir: string, name: string, text: string) => Op<void, StateError>;
  rename: (dir: string, from: string, to: string) => Op<void, StateError>;
  list: (dir: string) => Op<readonly string[], StateError>;
  newestChange: (dir: string) => Op<number | undefined, StateError>;
}
export interface DirectorFiles {
  readText: (path: string) => Op<string | undefined, StateError>;
  exists: (path: string) => Op<boolean>;
  readonly answers: AnswerFile;
  readonly stop: StopFilePort;
  readonly state: StateStore;
  readonly runs: RunFolderPort;
  appendEvent: (line: string) => Op<void, StateError>;
}
export interface Prompter {
  ask: (question: string) => Op<string, PromptError>;
  say: (line: string) => void;
}
export interface Signals {
  readonly sigint: number;
  readonly sigterm: number;
}
export interface SignalPort {
  counts: () => Signals;
  arrival: () => Promise<void>;
}
export interface LogEvent {
  readonly slot?: string;
  readonly runId?: string;
  readonly event: string;
  readonly detail?: Readonly<Record<string, JSONValue>>;
}
export interface Log {
  say: (line: string) => void;
  line: (who: string, text: string) => void;
  warn: (line: string) => void;
  event: (e: LogEvent) => void;
}
