import { isRecord } from '@better-effect/kernel/guards';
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

const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1;

export function optionProblems(value: JSONValue): readonly string[] {
  if (!isRecord(value)) return ['jobOptions.polish needs an object'];
  return Object.entries(value).flatMap(([key, given]) => {
    if (!Object.hasOwn(DEFAULT_OPTIONS, key)) return [`jobOptions.polish has no key ${key}`];
    return isCount(given) ? [] : [`jobOptions.polish.${key} needs a whole number from 1 up`];
  });
}

export function optionsOf(value: JSONValue | undefined): PolishOptions {
  const given = isRecord(value) ? value : {};
  const read = (key: keyof PolishOptions): number => {
    const found = given[key];
    return isCount(found) ? found : DEFAULT_OPTIONS[key];
  };
  return {
    issuesOfPage: read('issuesOfPage'),
    pagesInPass: read('pagesInPass'),
    windowHours: read('windowHours'),
    holdDays: read('holdDays'),
    waitingFixes: read('waitingFixes'),
  };
}
