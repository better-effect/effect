import type { Op } from '@better-effect/kernel';
import type { PromptError } from '@better-effect/zf-model';

export interface Prompter {
  ask: (question: string) => Op<string, PromptError>;
  say: (line: string) => void;
  choose?: (
    question: string,
    options: readonly string[],
  ) => Op<readonly number[] | undefined, PromptError>;
  close?: () => void;
}
