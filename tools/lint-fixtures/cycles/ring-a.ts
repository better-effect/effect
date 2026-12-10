import { stepB } from './ring-b.ts';

export const stepA = (): number => stepB() + 1;
