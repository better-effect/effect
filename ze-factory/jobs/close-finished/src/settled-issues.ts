import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
import type { Hold } from './person-text.ts';

export interface SettledItem {
  readonly number: number;
  readonly body: string;
  readonly labels: readonly string[];
  readonly blockedBy: number;
  readonly updatedAt: string | undefined;
  readonly comments: readonly TrackerComment[];
  readonly now: number;
}

export interface SettledClose {
  readonly word: 'Verified' | 'Not needed';
  readonly reason: 'completed' | 'not planned';
  readonly url: string;
  readonly createdAt: string;
}

export type Settled = SettledClose | 'young' | Hold | undefined;

export const settledCloseOf: (item: SettledItem) => Settled = () => {
  return notImplemented();
};
