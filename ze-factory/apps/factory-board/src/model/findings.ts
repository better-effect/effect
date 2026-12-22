import { notImplemented } from '@better-effect/kernel';
import type { Finding, FactoryBoardState, FindingRule } from './types.ts';

export type FindingInput = Pick<
  FactoryBoardState,
  'head' | 'runners' | 'jobs' | 'pulls' | 'runs'
> & { readonly now: number };

export const findingsOf: (input: FindingInput) => readonly Finding[] = notImplemented;

export const ruleTodo: (rule: FindingRule) => string = notImplemented;
