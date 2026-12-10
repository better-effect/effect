import type { Leaf } from './types-b.ts';

export interface Tree {
  readonly leaves: readonly Leaf[];
}
