export type Harness = 'claude' | 'codex' | 'opencode' | 'grok';

export interface SessionKey {
  readonly harness: Harness;
  readonly sessionID: string;
}

export type SessionState =
  | { readonly kind: 'model'; readonly since: number }
  | {
      readonly kind: 'tool';
      readonly name: string;
      readonly since: number;
      readonly detail: string;
    }
  | { readonly kind: 'idle'; readonly since: number };

export type Verdict =
  | { readonly kind: 'ok' }
  | { readonly kind: 'hung-tool'; readonly tool: string; readonly age: number }
  | { readonly kind: 'hung-model'; readonly age: number }
  | { readonly kind: 'provider-errors'; readonly status: string; readonly count: number }
  | { readonly kind: 'provider-stopped'; readonly status: string; readonly age: number }
  | { readonly kind: 'died' }
  | { readonly kind: 'ended-early' }
  | { readonly kind: 'failed-at-start' }
  | { readonly kind: 'looping'; readonly tool: string; readonly repeats: number }
  | { readonly kind: 'uncommitted'; readonly files: number }
  | { readonly kind: 'unpushed'; readonly commits: number }
  | { readonly kind: 'git-broken'; readonly reason: string }
  | { readonly kind: 'wrong-place'; readonly reason: string }
  | { readonly kind: 'claim-without-worker' }
  | { readonly kind: 'stalled-pr' }
  | { readonly kind: 'restart-loop' }
  | { readonly kind: 'queued-behind-failed-run' }
  | { readonly kind: 'waiting-for-answer' }
  | { readonly kind: 'usage-limit' }
  | { readonly kind: 'no-data' };

export type ReadHow = 'read' | 'shell';

export interface ProcessFileRead {
  readonly time: number;
  readonly path: string;
  readonly how: ReadHow;
}

export interface SessionCounts {
  readonly modelCalls: number;
  readonly toolCalls: number;
  readonly apiErrors: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export interface SlowTool {
  readonly name: string;
  readonly duration: number;
  readonly detail: string;
}

export interface SlowSplit {
  readonly model: number;
  readonly tools: number;
  readonly firstToken: number;
  readonly slowestTools: readonly SlowTool[];
}

export interface SessionTelemetry {
  readonly key: SessionKey;
  readonly slot: string | undefined;
  readonly brief: string | undefined;
  readonly model: string | undefined;
  readonly firstEventAt: number;
  readonly lastEventAt: number;
  readonly state: SessionState;
  readonly verdict: Verdict;
  readonly counts: SessionCounts;
  readonly slow: SlowSplit;
  readonly reads: readonly ProcessFileRead[];
  readonly compare?: ReadComparison;
}

export interface WorkerRow {
  readonly worker: string | undefined;
  readonly issue: number | undefined;
  readonly pullRequest: number | undefined;
  readonly branch: string | undefined;
  readonly worktree: string | undefined;
  readonly runId?: string | undefined;
  readonly session: SessionTelemetry | undefined;
  readonly verdicts: readonly Verdict[];
  readonly next: string;
}

export interface Limits {
  readonly hungTool: number;
  readonly hungModel: number;
  readonly providerErrors: number;
}

export type EventKind =
  | 'prompt'
  | 'model-end'
  | 'model-error'
  | 'first-token'
  | 'tool-start'
  | 'tool-end'
  | 'response'
  | 'other';

export interface SessionEvent {
  readonly key: SessionKey;
  readonly time: number;
  readonly kind: EventKind;
  readonly name: string;
  readonly id: string;
  readonly text: string;
  readonly model: string;
  readonly status: string;
  readonly duration: number;
  readonly firstToken: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export interface BranchDeviation {
  readonly route: string;
  readonly branches: readonly string[];
}

export interface OrderDeviation {
  readonly file: string;
  readonly before: string;
}

export interface ReadComparison {
  readonly entry: string | undefined;
  readonly agentsRead: boolean;
  readonly steps: number;
  readonly reachedSteps: number;
  readonly skipped: readonly string[];
  readonly twoBranches: readonly BranchDeviation[];
  readonly offPath: readonly string[];
  readonly outOfOrder: readonly OrderDeviation[];
}

export interface UsageEvent {
  readonly harness: Harness;
  readonly sessionID: string;
  readonly time: number;
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
}
