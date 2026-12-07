// Compile-time assertion helpers for type tests. No-ops at run time; a failed assertion is a typecheck error.
// Test code only; frozen once committed.
/* eslint-disable @typescript-eslint/no-unused-vars -- type parameters exist only for the compile-time check */

/** True when each type is assignable to the other. */
export type Mutual<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false;

/** Compile error unless Actual and Expected are mutually assignable. */
export function expectMutual<Actual, Expected>(
  ..._ok: Mutual<Actual, Expected> extends true ? [] : [error: 'types are not mutually assignable']
): void {}
