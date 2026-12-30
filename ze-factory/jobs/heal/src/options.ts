import { notImplemented } from '@better-effect/kernel';
import type { JSONValue } from '@better-effect/zf-model';

export interface HealOptions {
  readonly runsInStage: number;
  readonly weeklyPart: boolean;
}

export const optionProblems: (value: JSONValue) => readonly string[] = notImplemented;

export const optionsOf: (value: JSONValue | undefined) => HealOptions = notImplemented;
