import { fromB } from './runtime-b.ts';

export const fromA = (): number => fromB() + 1;
