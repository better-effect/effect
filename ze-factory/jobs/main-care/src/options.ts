import { notImplemented } from '@better-effect/kernel';
import type { JSONValue } from '@better-effect/zf-model';

export interface MainCareOptions {
  readonly personMerges: readonly string[];
}

export const DEFAULT_PERSON_MERGES: readonly string[] = Object.freeze([]);

export const optionProblems: (value: JSONValue) => readonly string[] = notImplemented;

export const optionsOf: (value: JSONValue | undefined) => MainCareOptions = notImplemented;
