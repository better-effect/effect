export type HoldBy = 'sigint' | 'stop-flag' | 'stop-file' | 'sweep-log' | 'cap' | 'breaker';
export interface DirectorFailures {
  readonly count: number;
  readonly cause: string;
  readonly at?: string;
  readonly stage?: string;
}
export interface Cooldown {
  readonly issue: number;
  readonly until: string;
  readonly why: string;
  readonly failures: number;
  readonly failedAt?: string;
  readonly stage?: string;
  readonly director?: DirectorFailures;
}
export interface Hold {
  readonly at: string;
  readonly by: HoldBy;
}
export interface SweepLogRecord {
  readonly issue: number;
  readonly startCommentId: number | null;
  readonly endCommentId: number | null;
}
