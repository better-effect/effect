import { notImplemented } from '@better-effect/kernel';
import type { JSONValue } from '@better-effect/zf-model';

export interface PolishOptions {
  readonly issuesOfPage: number;
  readonly pagesInPass: number;
  readonly windowHours: number;
  readonly holdDays: number;
  readonly waitingFixes: number;
}

export const DEFAULT_OPTIONS: PolishOptions = Object.freeze({
  issuesOfPage: 3,
  pagesInPass: 10,
  windowHours: 72,
  holdDays: 14,
  waitingFixes: 20,
});

export const optionProblems: (value: JSONValue) => readonly string[] = () => {
  return notImplemented();
};

export const optionsOf: (value: JSONValue | undefined) => PolishOptions = () => {
  return notImplemented();
};
