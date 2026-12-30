import { notImplemented } from '@better-effect/kernel';
import type { TrackerComment } from '@better-effect/zf-model';

export type EntryKind = 'guess' | 'search' | 'stop';

export interface PathEntry {
  readonly page: string | undefined;
  readonly kind: EntryKind;
  readonly missing: string;
  readonly issue: number;
  readonly comment: number;
  readonly at: string;
}

export const entriesOf: (
  comment: TrackerComment,
  issue: number,
  folder: string,
) => readonly PathEntry[] = () => {
  return notImplemented();
};
