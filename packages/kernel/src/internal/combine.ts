// Internal precedence helper: several endings observed in order become one winner plus the rest as errors.
import { err } from '../result.ts';
import type { OpResult } from '../result.ts';
import type { RunContext } from '../types.ts';
import { reportEnding } from './ending.ts';
import type { EndingKind } from './ending.ts';

export interface ObservedEnding {
  readonly kind: EndingKind;
  readonly value: unknown;
}

export interface CombinedEnding {
  readonly kind: EndingKind;
  readonly value: unknown;
  readonly errors: readonly unknown[];
}

export const NO_ENDINGS_MESSAGE = 'combineEndings needs at least one ending';

// Precedence: defect over failure over aborted. Several defects become one AggregateError (the thrown objects stay untouched).
export function combineEndings(observed: readonly ObservedEnding[]): CombinedEnding {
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
    throw new RangeError(NO_ENDINGS_MESSAGE);
  }
  return {
    kind: winner.kind,
    value: winner.value,
    errors: observed.filter((ending) => ending !== winner).map((e) => e.value),
  };
}

// The shared tail of every combinator run: report the combined ending, then fail with it or throw it.
export function endWith(
  ctx: RunContext | undefined,
  observed: readonly ObservedEnding[],
): OpResult<never, unknown> {
  const combined = combineEndings(observed);
  if (combined.errors.length > 0) {
    reportEnding(ctx, combined);
  }
  if (combined.kind === 'failure') {
    return err(combined.value);
  }
  throw combined.value;
}
