export type CallPriority = 'must' | 'may';

export interface GhTally {
  readonly kinds: Readonly<Record<string, number>>;
  readonly notModified: number;
  readonly purposes?: Readonly<Record<string, number>>;
  readonly refused?: Readonly<Record<string, number>>;
}

export interface TrackerBudget {
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt: number;
  readonly low: boolean;
  readonly graphqlRemaining?: number;
  readonly graphqlLow?: boolean;
}
