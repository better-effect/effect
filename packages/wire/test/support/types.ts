/* rslint-disable @typescript-eslint/no-unused-vars -- type parameters exist only for the compile-time check */

export type Mutual<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false;

export function expectMutual<Actual, Expected>(
  ..._ok: Mutual<Actual, Expected> extends true ? [] : [error: 'types are not mutually assignable']
): void {}
