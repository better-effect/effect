export type DeferReason = 'classification' | 'no-priority' | 'body-says-person' | 'body-says-kind';
export type SkipReason =
  | 'parked'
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
