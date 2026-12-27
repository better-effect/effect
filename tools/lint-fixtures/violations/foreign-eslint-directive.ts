import { panic } from '@better-effect/core';

export function readValue(value: number | undefined): number {
  // eslint-disable-next-line @better-effect/no-generic-error -- eslint spelling of an oxlint rule
  if (value === undefined) return panic(new Error('no value'));
  return value;
}
