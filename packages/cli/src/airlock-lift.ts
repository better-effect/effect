import { notImplemented } from '@better-effect/kernel';
import type { ImportExtension } from './types.ts';

export interface LiftInput {
  readonly file: string;
  readonly text: string;
  readonly mark: string;
  readonly target: string;
  readonly style: ImportExtension;
}

export const liftAirlocks: (input: LiftInput) => string | undefined = notImplemented;

export const unmarkAirlocks: (text: string, mark: string) => string | undefined = notImplemented;
