import { notImplemented } from '@better-effect/kernel';
import type { Step } from './errors.ts';

export interface RecordPlace {
  readonly root: string;
  readonly groups: readonly string[];
  readonly template: string;
  readonly records: string;
}

export interface RecordCheck {
  readonly version: string;
  readonly file: string | undefined;
  readonly problems: readonly string[];
}

export const RECORD_RESULTS: readonly string[] = Object.freeze([
  'pass',
  'fail',
  'blocked',
  'not run',
]);

export const checkReleaseRecord: (place: RecordPlace) => Step<RecordCheck> = notImplemented;
