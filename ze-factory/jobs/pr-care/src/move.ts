import { notImplemented } from '@better-effect/kernel';
import type { PullFacts } from './pull-facts.ts';

export type MoveRow = 'code-conflict' | 'broken-pr-return';

export interface Move {
  readonly row: MoveRow;
  readonly from: string;
  readonly to: string;
  readonly marker: 'conflict' | 'failed-check';
}

export const moveOf: (facts: PullFacts) => Move | undefined = notImplemented;
