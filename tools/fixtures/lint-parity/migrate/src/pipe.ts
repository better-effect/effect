import { Effect } from 'effect';

declare const x: { pipe: (step: unknown) => unknown };
declare const f: (value: number) => number;

export const mapped = x.pipe(Effect.map(f));
