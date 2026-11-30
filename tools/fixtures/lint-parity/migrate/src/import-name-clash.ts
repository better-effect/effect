import { Effect } from 'effect';

declare const double: (n: number) => unknown;

export const run = (n: number) => Effect.runPromise(double(n));
