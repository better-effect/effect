/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/no-unnecessary-type-parameters -- type parameters and arguments exist only for the compile-time check */

export type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;

export type Mutual<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false;

export type KeysOfUnion<T> = T extends unknown ? keyof T : never;

export function expectEqual<Actual, Expected>(
  ..._ok: Equal<Actual, Expected> extends true ? [] : [error: 'types are not identical']
): void {}

export function expectMutual<Actual, Expected>(
  ..._ok: Mutual<Actual, Expected> extends true ? [] : [error: 'types are not mutually assignable']
): void {}

export function expectAssignable<Target, Source>(
  ..._ok: [Source] extends [Target] ? [] : [error: 'source is not assignable to target']
): void {}

export function expectNotAssignable<Target, Source>(
  ..._ok: [Source] extends [Target] ? [error: 'source is assignable to target'] : []
): void {}

export function expectType<Expected>(): <Actual>(
  _value: Equal<Actual, Expected> extends true ? Actual : never,
) => void {
  return () => {};
}

export function typeOnly(_check: (...args: never[]) => unknown): void {}
