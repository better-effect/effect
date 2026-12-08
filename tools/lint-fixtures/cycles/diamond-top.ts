import { left } from './diamond-left.ts';
import { right } from './diamond-right.ts';

export const top = (): number => left() + right();
