import type { SessionTelemetry } from '@better-effect/tools-otel-report';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';

export interface Worktree {
  readonly path: string;
  readonly branch: string | undefined;
  readonly changed: readonly string[];
  readonly unpushed: number;
  readonly broken: string | undefined;
}

export interface Claim {
  readonly issue: number;
  readonly stage: string;
  readonly worker: string;
  readonly leaseUntil: number;
}

export interface HarnessProcess {
  readonly pid: number;
  readonly harness: string;
  readonly directory: string;
}

export interface SlotRun {
  readonly status: string;
  readonly requestedAt: number;
  readonly completedAt: number;
  readonly startedAt?: number | undefined;
  readonly runID?: string | undefined;
}

export interface SlotRuns {
  readonly slot: string;
  readonly runs: readonly SlotRun[];
  readonly threadID?: string | undefined;
  readonly pendingRequests?: number | undefined;
  readonly snoozedUntil?: number | undefined;
  readonly limitResetAt?: number | undefined;
  readonly limitRunID?: string | undefined;
}

export interface SessionLink {
  readonly session: string;
  readonly threadID: string;
  readonly live: boolean;
  readonly lastStatus: string;
}

export interface RecordedRun {
  readonly agentId: string;
  readonly issue: number;
  readonly state: string;
  readonly pull: number | undefined;
  readonly runId: string;
  readonly branch: string | undefined;
  readonly detached: boolean;
  readonly worktree: string | undefined;
  readonly phase: string;
  readonly live: boolean;
}

export interface DirectorFacts {
  readonly alive: boolean;
  readonly slots: number;
  readonly runs: readonly RecordedRun[];
}

export interface Facts {
  readonly now: number;
  readonly entries: readonly HarnessTelemetry[];
  readonly sessions: readonly SessionTelemetry[] | undefined;
  readonly directories: ReadonlyMap<string, string>;
  readonly processes: readonly HarnessProcess[] | undefined;
  readonly worktrees: readonly Worktree[] | undefined;
  readonly claims: readonly Claim[] | undefined;
  readonly pulls: ReadonlyMap<number, number>;
  readonly remoteBranches: ReadonlySet<string> | undefined;
  readonly runs: readonly SlotRuns[] | undefined;
  readonly runsSource: string;
  readonly links?: readonly SessionLink[] | undefined;
  readonly mainClone?: Worktree | undefined;
  readonly director?: DirectorFacts | undefined;
}

export interface DiagnosisLimits {
  readonly silence: number;
  readonly failedAtStart: number;
  readonly restartLoop: number;
  readonly endedEarly: number;
  readonly endedEarlyTools: number;
  readonly looping: number;
  readonly loopingCalls: number;
}

export interface TrackerFacts {
  readonly claims: readonly Claim[] | undefined;
  readonly pulls: ReadonlyMap<number, number>;
}

export interface RunSource {
  readonly runs: readonly SlotRuns[] | undefined;
  readonly links: readonly SessionLink[] | undefined;
  readonly source: string;
}

export interface GitAnswer {
  readonly failed: boolean;
  readonly stdout: string;
}

export type GitRun = (directory: string, args: readonly string[]) => Promise<GitAnswer>;

export interface ListedWorktree {
  readonly path: string;
  readonly branch: string | undefined;
}

export interface RepositoryFacts {
  readonly clone: string | undefined;
  readonly listed: readonly ListedWorktree[] | undefined;
  readonly remoteBranches: ReadonlySet<string> | undefined;
  readonly mainClone: Worktree | undefined;
}
