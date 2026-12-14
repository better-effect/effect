import type { SessionTelemetry } from '@better-effect/tools-otel-report';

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
}

export interface SlotRuns {
  readonly slot: string;
  readonly runs: readonly SlotRun[];
}

export interface Facts {
  readonly now: number;
  readonly sessions: readonly SessionTelemetry[] | undefined;
  readonly directories: ReadonlyMap<string, string>;
  readonly processes: readonly HarnessProcess[] | undefined;
  readonly worktrees: readonly Worktree[] | undefined;
  readonly claims: readonly Claim[] | undefined;
  readonly pulls: ReadonlyMap<number, number>;
  readonly remoteBranches: ReadonlySet<string> | undefined;
  readonly runs: readonly SlotRuns[] | undefined;
  readonly runsSource: string;
}

export interface DiagnosisLimits {
  readonly silence: number;
  readonly failedAtStart: number;
}
