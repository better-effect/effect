import { notImplemented } from '@better-effect/kernel';
import type { ClaimHit, GateHit, IssueFacts, SignHit } from './signs.ts';

export interface Hit {
  readonly issue: number;
  readonly stage: string;
  readonly signs: readonly SignHit[];
  readonly cause: string;
}

export interface Found {
  readonly hits: readonly Hit[];
  readonly gates: readonly GateHit[];
  readonly claims: readonly ClaimHit[];
}

export const hitsOf: (facts: readonly IssueFacts[]) => readonly Hit[] = notImplemented;

export const newOf: (found: Found, read: Readonly<Record<string, unknown>>) => Found =
  notImplemented;
