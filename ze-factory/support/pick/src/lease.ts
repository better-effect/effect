import { notImplemented } from '@better-effect/kernel';

export const leaseEndOf: (claim: {
  readonly leaseUntil: string;
  readonly editedAt: string;
  readonly leaseMs: number;
}) => number = notImplemented;
