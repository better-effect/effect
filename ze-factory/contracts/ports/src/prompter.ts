import type { Op } from '@better-effect/kernel';
import type { PromptError } from '@better-effect/zf-model/internal/errors.ts';

export interface Prompter {
  ask: (question: string) => Op<string, PromptError>;
  say: (line: string) => void;
}
