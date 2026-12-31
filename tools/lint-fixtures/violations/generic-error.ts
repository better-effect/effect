import { panic } from '@better-effect/core';

export function readValue(value: number | undefined): number {
  if (value === undefined) return panic(new Error('no value'));
  return value;
}

export class FixtureFailure extends Error {}
