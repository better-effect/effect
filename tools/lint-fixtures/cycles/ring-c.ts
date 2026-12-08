import { stepA } from './ring-a.ts';

export const stepC = (): number => 1;
export const restart = (): number => stepA();
