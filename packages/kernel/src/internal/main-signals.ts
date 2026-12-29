import { isArray, propertyOf } from '../guards.ts';
import { panic } from '../panic.ts';
import type { MainOptions, MainSignal } from '../run-main.ts';

const NOT_ONCE_ARRAY_MESSAGE = 'runMain: signals must be an array or an object with a once array';
const INVALID_ONCE_SIGNAL_MESSAGE = 'runMain: invalid signal in once';

export const SIGNAL_NUMBERS: Readonly<Record<MainSignal, number>> = Object.freeze({
  SIGHUP: 1,
  SIGINT: 2,
  SIGQUIT: 3,
  SIGTERM: 15,
  SIGBREAK: 21,
});

export type SignalSelection = NonNullable<MainOptions<unknown, unknown, object>['signals']>;

export interface SelectedSignals {
  readonly once: boolean;
  readonly names: Iterable<MainSignal>;
}

function isSignalName(value: unknown): value is MainSignal {
  return typeof value === 'string' && Object.hasOwn(SIGNAL_NUMBERS, value);
}

function* distinctSignalNames(values: readonly unknown[]): Generator<MainSignal, void> {
  const seen = new Set<MainSignal>();
  for (const value of values) {
    if (!isSignalName(value)) {
      return panic(new TypeError(INVALID_ONCE_SIGNAL_MESSAGE));
    }
    if (!seen.has(value)) {
      seen.add(value);
      yield value;
    }
  }
}

export function signalNames(selection: SignalSelection): SelectedSignals {
  if (isArray(selection)) {
    return { once: false, names: selection };
  }
  const values = propertyOf(selection, 'once', isArray);
  if (values === undefined) {
    return panic(new TypeError(NOT_ONCE_ARRAY_MESSAGE));
  }
  return { once: true, names: distinctSignalNames(values) };
}
