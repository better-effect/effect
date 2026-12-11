import { fromA } from './runtime-a.ts';

export const fromB = (): number => 1;
export const viaA = (): number => fromA();
