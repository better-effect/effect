import { map } from '@better-effect/core';

declare const source: { pipe: (step: unknown) => unknown };

export const chained = source.pipe(map((value: number) => value + 1));
