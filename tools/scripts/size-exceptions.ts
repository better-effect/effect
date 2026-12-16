export interface SizeException {
  readonly repository: string;
  readonly pr: number;
  readonly issue: number;
  readonly limit: number;
  readonly decision: string;
  readonly reason: string;
}

export const SIZE_EXCEPTIONS: readonly SizeException[] = [
  {
    repository: 'better-effect/effect',
    pr: 938,
    issue: 740,
    limit: 3000,
    decision: 'DL-218',
    reason: 'one PR for the airlock retry options, owner decision Q135 A',
  },
  {
    repository: 'better-effect/effect',
    pr: 866,
    issue: 743,
    limit: 3000,
    decision: 'DL-215',
    reason: 'one-time exception for the vocabulary check, owner decision Q134 A',
  },
];
