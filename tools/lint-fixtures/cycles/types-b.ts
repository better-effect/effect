import type { Tree } from './types-a.ts';

export interface Leaf {
  readonly parent?: Tree;
}
