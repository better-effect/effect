export type DeferReason = 'no-priority' | 'body-says-person' | 'body-says-kind';
export type SkipReason =
  | 'changed'
  | 'stage-history'
  | 'open-dependency'
  | 'write-failed'
  | 'read-back';

export interface IntakeTaken {
  readonly number: number;
}
export interface IntakeDeferred {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
  readonly why: DeferReason;
}
export interface IntakeSkipped {
  readonly number: number;
  readonly why: SkipReason;
}
export interface IntakeTake {
  readonly taken: readonly IntakeTaken[];
  readonly deferred: readonly IntakeDeferred[];
  readonly skipped: readonly IntakeSkipped[];
}
export type IntakeMention = 'none' | 'file' | 'missing';
export interface IntakePolicy {
  readonly runnerTakes: boolean;
  readonly skipIdlePass: boolean;
  readonly batch?: number;
  readonly setsKinds?: boolean;
  readonly readsOnce?: boolean;
  readonly clearsEvents?: boolean;
}
export interface IntakeOutcome {
  readonly mention: IntakeMention;
  readonly idle: boolean;
  readonly takenCount: number;
}
