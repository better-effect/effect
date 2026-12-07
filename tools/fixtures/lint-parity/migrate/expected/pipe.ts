import { map } from '@better-effect/core';

declare const x: { pipe: (step: unknown) => unknown };
declare const f: (value: number) => number;

export const mapped = map(x, f);
