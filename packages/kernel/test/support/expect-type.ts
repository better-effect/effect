// Compile-time assertion helpers for type-only specs. Everything here is a no-op at run time;
// a failed assertion shows up as a typecheck error on the calling line.
// Only `import type` from src/ is allowed in test support files.
/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/no-unnecessary-type-parameters -- type parameters and arguments exist only for the compile-time check */

/** True only when X and Y are the identical type (readonly, optionality and unions all count). */
export type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;

/** True when each type is assignable to the other (use where intersections make Equal too strict). */
export type Mutual<X, Y> = [X] extends [Y] ? ([Y] extends [X] ? true : false) : false;

/** Keys of every member of a union (plain keyof only yields the shared keys). */
export type KeysOfUnion<T> = T extends unknown ? keyof T : never;

/** Compile error unless Actual and Expected are identical. */
export function expectEqual<Actual, Expected>(
  ..._ok: Equal<Actual, Expected> extends true ? [] : [error: 'types are not identical']
): void {}

/** Compile error unless Actual and Expected are mutually assignable. */
export function expectMutual<Actual, Expected>(
  ..._ok: Mutual<Actual, Expected> extends true ? [] : [error: 'types are not mutually assignable']
): void {}

/** Compile error unless Source is assignable to Target. */
export function expectAssignable<Target, Source>(
  ..._ok: [Source] extends [Target] ? [] : [error: 'source is not assignable to target']
): void {}

/** Compile error when Source IS assignable to Target. */
export function expectNotAssignable<Target, Source>(
  ..._ok: [Source] extends [Target] ? [error: 'source is assignable to target'] : []
): void {}

/** `expectType<Expected>()(value)`: compile error unless the value's type is identical to Expected. */
export function expectType<Expected>(): <Actual>(
  _value: Equal<Actual, Expected> extends true ? Actual : never,
) => void {
  return () => {};
}

/**
 * Holds code that must compile but must never run (for example calls that are type errors on purpose).
 * The callback is accepted and dropped, so `@ts-expect-error` lines inside it are still type-checked.
 */
export function typeOnly(_check: (...args: never[]) => unknown): void {}
