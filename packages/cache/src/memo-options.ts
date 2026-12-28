import { panic } from '@better-effect/core';

export const INVALID_MEMO_IN_FLIGHT_MESSAGE = "memo: inFlight must be 'share' or 'separate', got ";

export function sharesInFlight(value: unknown): boolean {
  if (value === undefined || value === 'share') return true;
  if (value === 'separate') return false;
  return panic(new TypeError(`${INVALID_MEMO_IN_FLIGHT_MESSAGE}${describeInFlight(value)}`));
}

function describeInFlight(value: unknown): string {
  if (typeof value === 'string') return `'${value}'`;
  if (typeof value === 'number') return String(value);
  if (value === null) return 'null';
  return typeof value;
}

export function usableCapacity(capacity: number): boolean {
  return capacity === Number.POSITIVE_INFINITY || (Number.isInteger(capacity) && capacity >= 1);
}
