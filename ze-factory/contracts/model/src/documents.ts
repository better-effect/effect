import type { Blocker } from './board.ts';
import type { Independence } from './independence.ts';
import type { ReleaseReason, ResultOutcome, WorkState } from './model.ts';

export interface TrackerComment {
  readonly id: number;
  readonly url: string;
  readonly author: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly body: string;
  readonly trusted: boolean;
}
export interface TrackerReview {
  readonly id: number;
  readonly author: string;
  readonly state: string;
  readonly commitId: string;
  readonly body: string;
  readonly submittedAt: string;
  readonly url: string;
  readonly trusted: boolean;
}
export interface IssueSnapshot {
  readonly number: number;
  readonly restId: number;
  readonly title: string;
  readonly url: string;
  readonly state: 'open' | 'closed';
  readonly labels: readonly string[];
  readonly body: string;
  readonly createdAt: string;
  readonly assignees: readonly string[];
}
export interface PullCheck {
  readonly name: string;
  readonly status: string;
  readonly link: string;
  readonly runId: number | null;
  readonly at?: string;
  readonly source?: 'job' | 'status';
}
export interface PullSnapshot {
  readonly baseBranch?: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string;
  readonly draft: boolean;
  readonly state: 'open' | 'closed' | 'merged';
  readonly mergeable: string;
  readonly mergeState: string;
  readonly branch: string;
  readonly headSha: string;
  readonly headRepository: string;
  readonly trusted: boolean;
  readonly checks: readonly PullCheck[];
  readonly reviews: readonly TrackerReview[];
  readonly reviewComments: readonly TrackerComment[];
  readonly workModel?: string;
  readonly mergedAt?: string;
  readonly closedAt?: string;
}
export interface EndedPull {
  readonly baseBranch?: string;
  readonly number: number;
  readonly state: 'closed' | 'merged';
  readonly closedAt: string;
  readonly mergedAt?: string;
  readonly headRepository: string;
  readonly crossRepository: boolean;
}
export interface QueueEvent {
  readonly kind: 'added' | 'removed';
  readonly at: string;
  readonly reason: string | null;
  readonly beforeSha: string | null;
}
export interface QueueState {
  readonly state: string;
  readonly headSha: string;
  readonly entry: string | null;
  readonly events: readonly QueueEvent[];
}
export interface GroupRun {
  readonly name: string;
  readonly conclusion: string;
  readonly runId: number | null;
}
export interface IssueRef {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly labels: readonly string[];
}
export interface CreatedIssue {
  readonly number: number;
  readonly title: string;
  readonly state: 'open' | 'closed';
  readonly body: string;
  readonly createdAt: string;
}
export interface ItemSnapshot {
  readonly issue: IssueSnapshot;
  readonly issueComments: readonly TrackerComment[];
  readonly pull: PullSnapshot | undefined;
  readonly endedPull?: EndedPull;
  readonly pullComments: readonly TrackerComment[];
  readonly blockers: readonly Blocker[];
  readonly claimRefs: readonly string[];
  readonly readAt: number;
}
export type EntryKind = 'responsibility' | 'route' | 'task';
export interface NewestMarker {
  readonly key: string;
  readonly firstLine: string;
  readonly url: string;
  readonly createdAt: string;
  readonly on: 'issue' | 'pr';
}
export interface Continuation {
  readonly runId: string;
  readonly step: string;
  readonly head: string;
}
export interface OrderBlocker {
  readonly number: number;
  readonly decision: boolean;
}
export interface OrderFacts {
  readonly stageLabel: string;
  readonly newestMarker: NewestMarker | null;
  readonly mergeState: string | null;
  readonly failedChecks: readonly string[];
  readonly runningChecks: number;
  readonly frozenSha: string | null;
  readonly independence: Independence | null;
  readonly blockers: readonly OrderBlocker[];
  readonly continues: Continuation | null;
}
export interface OrderMarkerRow {
  readonly key: string;
  readonly text: string;
}
export interface OrderPointer {
  readonly path: string;
  readonly from: 'diff' | 'issue';
  readonly ranges: readonly string[];
  readonly spec?: string;
  readonly note?: string;
}
export interface OrderPackSource {
  readonly path: string;
  readonly digest: string;
}
export interface OrderInput {
  readonly name: string;
  readonly path: string;
  readonly what: string;
  readonly bytes?: number;
}
export interface GateFinding {
  readonly what: string;
  readonly logs: readonly string[];
  readonly exit: string | undefined;
}
export interface RoundGate {
  readonly name: string;
  readonly findings: readonly GateFinding[];
}
export type FollowUp =
  | {
      readonly kind: 'inputs' | 'gate' | 'refused';
      readonly runId: string;
      readonly round: number;
      readonly file: string;
    }
  | {
      readonly kind: 'nudge';
      readonly runId: string;
      readonly nudge: number;
      readonly resultFile: string;
    };
export interface OrderPull {
  readonly number: number;
  readonly branch: string;
  readonly headSha: string;
  readonly draft: boolean;
}
export interface OrderWorktree {
  readonly path: string;
  readonly branch: string | null;
  readonly detached: boolean;
  readonly baseSha: string;
  readonly behindMain?: number;
  readonly mergedMain?: string;
  readonly mainConflicts?: readonly string[];
}
export interface OrderEntry {
  readonly kind: EntryKind;
  readonly path: string;
  readonly line: string;
}
export interface WorkOrder {
  readonly workflow?: { readonly name: string; readonly expedited: boolean };
  readonly version: 1;
  readonly runId: string;
  readonly agentId: string;
  readonly model: string;
  readonly vendor: string;
  readonly repository: string;
  readonly mainClone: string;
  readonly mainSha: string;
  readonly originMain?: string;
  readonly markerRows?: readonly OrderMarkerRow[];
  readonly pack?: readonly OrderPackSource[];
  readonly pointers?: readonly OrderPointer[];
  readonly attributesPlanned?: boolean;
  readonly plannedFiles?: readonly string[];
  readonly redFiles?: readonly string[];
  readonly issue: { readonly number: number; readonly title: string; readonly url: string };
  readonly state: WorkState;
  readonly round: number | null;
  readonly pull: OrderPull | null;
  readonly worktree: OrderWorktree | null;
  readonly runDir: string;
  readonly resultFile: string;
  readonly resultSchema: string;
  readonly entry: OrderEntry;
  readonly facts: OrderFacts;
  readonly inputs: readonly OrderInput[];
  readonly allowedEffects: readonly EffectKind[];
  readonly limits: { readonly inputRounds: number; readonly gateRounds: number };
  readonly rules: readonly string[];
}
export type IssueTarget = number | { readonly fromEffect: string };
export type ResultEffect =
  | { readonly kind: 'push' }
  | {
      readonly kind: 'comment';
      readonly on: 'issue' | 'pr';
      readonly marker: string;
      readonly bodyFile: string;
      readonly issue?: IssueTarget;
    }
  | {
      readonly kind: 'swap-state-label';
      readonly from: string;
      readonly to: string;
      readonly row: string;
    }
  | {
      readonly kind: 'add-label' | 'remove-label';
      readonly label: string;
      readonly issue?: IssueTarget;
    }
  | { readonly kind: 'edit-issue-body' | 'edit-pr-body'; readonly bodyFile: string }
  | { readonly kind: 'open-pr'; readonly draft: boolean; readonly bodyFile: string }
  | {
      readonly kind:
        | 'mark-pr-ready'
        | 'convert-pr-to-draft'
        | 'queue-pr'
        | 'enqueue-pr'
        | 'update-branch'
        | 'rerun-verdict';
    }
  | { readonly kind: 'review'; readonly file: string }
  | {
      readonly kind: 'verdict-status';
      readonly state: 'success' | 'pending' | 'failure';
      readonly description: string;
    }
  | {
      readonly kind: 'file-issue';
      readonly id: string;
      readonly title: string;
      readonly bodyFile: string;
      readonly labels: readonly string[];
      readonly parent?: number;
    }
  | { readonly kind: 'add-dependency' | 'remove-dependency'; readonly blocker: IssueTarget }
  | {
      readonly kind: 'close-issue';
      readonly reason: 'completed' | 'not planned';
      readonly comment: string;
      readonly issue?: IssueTarget;
    }
  | { readonly kind: 'rerun-failed-jobs'; readonly run: number }
  | { readonly kind: 'dismiss-review'; readonly review: number; readonly message: string }
  | {
      readonly kind: 'reply-thread';
      readonly pr: number;
      readonly thread: string;
      readonly bodyFile: string;
    }
  | {
      readonly kind: 'resolve-thread' | 'reopen-thread';
      readonly pr: number;
      readonly thread: string;
    };
export type EffectKind = ResultEffect['kind'];
export type RunTargetName =
  | 'test'
  | 'typecheck'
  | 'lint'
  | 'build'
  | 'changed-lint'
  | `test-${string}`;
export type ResultRequest =
  | { readonly kind: 'issue' | 'pr'; readonly number: number }
  | { readonly kind: 'search'; readonly query: string }
  | { readonly kind: 'failed-log'; readonly run: number }
  | {
      readonly kind: 'scratch-worktree';
      readonly base: 'origin/main' | 'issue-branch' | 'issue-branch-merged-with-main';
    }
  | {
      readonly kind: 'run-tests';
      readonly specs: readonly string[];
      readonly at?: string;
      readonly base?: 'origin/main' | 'issue-branch' | 'issue-branch-merged-with-main';
      readonly patch?: string;
    }
  | {
      readonly kind: 'run-target';
      readonly target: RunTargetName;
      readonly project: string;
      readonly base?: 'origin/main' | 'issue-branch' | 'issue-branch-merged-with-main';
      readonly patch?: string;
    };
export interface OffPath {
  readonly kind: 'guess' | 'search' | 'stop';
  readonly file: string;
  readonly missing: string;
}
export interface ResultFile {
  readonly change?: {
    readonly base: string;
    readonly patch?: string;
    readonly message: string;
    readonly remove?: readonly string[];
    readonly trailers?: readonly string[];
  };
  readonly verification?: string;
  readonly version: 1;
  readonly runId: string;
  readonly outcome: ResultOutcome;
  readonly releaseReason?: ReleaseReason;
  readonly step: string;
  readonly summary: string;
  readonly cause?: string;
  readonly expectedRedFailures?: boolean;
  readonly effects: readonly ResultEffect[];
  readonly requests?: readonly ResultRequest[];
  readonly trace: { readonly read: readonly string[]; readonly offPath: readonly OffPath[] };
}
export interface JobResult {
  readonly version: 1;
  readonly runId: string;
  readonly outcome: 'completed' | 'failed';
  readonly summary: string;
  readonly note: string;
}
export interface UnpricedUse {
  readonly model: string;
  readonly tokens: number;
}
export interface TelemetryRow {
  readonly state: string;
  readonly verdict: string;
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
  readonly unpriced: readonly UnpricedUse[];
}
export type UsageGap = 'no-session' | 'no-telemetry' | 'no-slot' | 'harness-reports-none';
export type UsageWord = 'reported' | UsageGap;
export interface Usage {
  readonly tokens: number | 'unknown';
  readonly tokensIn: number | 'unknown';
  readonly tokensCached: number | 'unknown';
  readonly tokensOut: number | 'unknown';
  readonly cost: number | 'unknown' | 'unpriced';
  readonly price: string;
  readonly usage: UsageWord;
  readonly unpriced: readonly UnpricedUse[];
}
