import { notImplemented } from '@better-effect/kernel';
import type { IssueFacts, SignHit } from './signs.ts';

export interface Hit {
  readonly issue: number;
  readonly signs: readonly SignHit[];
}

export const hitsOf: (facts: readonly IssueFacts[]) => readonly Hit[] = notImplemented;

export const newHits: (
  hits: readonly Hit[],
  read: Readonly<Record<string, unknown>>,
) => readonly Hit[] = notImplemented;

export const commentLineOf: (hit: Hit) => string | undefined = notImplemented;
