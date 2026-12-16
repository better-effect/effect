import { stepC } from './ring-c.ts';

export const stepB = (): number => stepC() + 1;
