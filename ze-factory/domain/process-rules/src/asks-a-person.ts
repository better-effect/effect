import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';
import type { MarkerKey } from './marker-keys.ts';

export type NewestKey = MarkerKey | 'other';

export const newestKeyOf: (comments: readonly TrackerComment[]) => NewestKey | undefined =
  notImplemented;

export const asksAPerson: (newest: NewestKey | undefined) => boolean = notImplemented;
