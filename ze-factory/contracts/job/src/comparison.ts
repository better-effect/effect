import type { Op } from '@better-effect/kernel';
import type { InitialOrder, JobFault } from './contract.ts';

export interface WordingChange {
  readonly before: string;
  readonly after: string;
}
interface Excluded {
  readonly kind: 'excluded';
  readonly reason: string;
}
interface Attempt {
  readonly kind: 'done';
  readonly environment: string;
  readonly output: string;
}
interface Judgement {
  readonly kind: 'judged';
  readonly first: string;
  readonly second: string;
  readonly winner: 'first' | 'second' | 'tie' | 'uncertain';
  readonly reason: string;
}
export interface ComparisonPort {
  readonly revision: string;
  readonly flip: () => boolean;
  readonly perform: (input: {
    readonly order: InitialOrder;
    readonly edit: WordingChange | undefined;
  }) => Op<Attempt | Excluded, JobFault>;
  readonly evaluate: (input: {
    readonly first: string;
    readonly second: string;
    readonly expected: string;
  }) => Op<Judgement | Excluded, JobFault>;
}
