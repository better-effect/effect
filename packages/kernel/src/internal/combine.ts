import { panic } from '../panic.ts';
import { err } from '../result.ts';
import type { OpResult } from '../result.ts';
import type { RunContext } from '../types.ts';
import { reportEnding } from './ending.ts';
import { unreachable } from '../unreachable.ts';

export type ObservedEnding<E = unknown> =
  | { readonly kind: 'failure'; readonly value: E }
  | { readonly kind: 'defect' | 'aborted'; readonly value: unknown };

export type CombinedEnding<E = unknown> = ObservedEnding<E> & {
  readonly errors: readonly unknown[];
};

export const NO_ENDINGS_MESSAGE = 'combineEndings needs at least one ending';

export function combineEndings<E>(observed: readonly ObservedEnding<E>[]): CombinedEnding<E> {
  const defects = observed.filter((ending) => ending.kind === 'defect');
  if (defects.length > 0) {
    const value =
      defects.length === 1 && defects[0] !== undefined
        ? defects[0].value
        : new AggregateError(defects.map((ending) => ending.value));
    return {
      kind: 'defect',
      value,
      errors: observed.filter((ending) => ending.kind !== 'defect').map((e) => e.value),
    };
  }
  const winner =
    observed.find((ending) => ending.kind === 'failure') ??
    observed.find((ending) => ending.kind === 'aborted');
  if (winner === undefined) {
    return unreachable(NO_ENDINGS_MESSAGE);
  }
  return {
    ...winner,
    errors: observed.filter((ending) => ending !== winner).map((e) => e.value),
  };
}

export function endWith<E>(
  ctx: RunContext | undefined,
  observed: readonly ObservedEnding<E>[],
): OpResult<never, E> {
  const combined = combineEndings(observed);
  if (combined.errors.length > 0) {
    reportEnding(ctx, combined);
  }
  if (combined.kind === 'failure') {
    return err(combined.value);
  }
  return panic(combined.value);
}
