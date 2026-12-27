export type CallPriority = 'first' | 'must' | 'may';

export interface GhTally {
  readonly kinds: Readonly<Record<string, number>>;
  readonly notModified: number;
  readonly notModifiedKinds?: Readonly<Record<string, number>>;
  readonly userKinds?: Readonly<Record<string, number>>;
}

export interface WriteLaneReport {
  readonly writes: number;
  readonly waited: number;
  readonly waitedMs: number;
  readonly longestMs: number;
  readonly refused: number;
  readonly createsInHour: number;
}

export type BudgetLevel = 'ok' | 'slow' | 'no-claims' | 'first-only';

export interface TrackerBudget {
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: number;
  readonly low: boolean;
  readonly level?: BudgetLevel;
  readonly graphqlRemaining?: number;
  readonly graphqlResetAt?: number;
  readonly writesShutMs?: number;
}
