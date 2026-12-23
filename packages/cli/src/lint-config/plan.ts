import { notImplemented } from '@better-effect/kernel';
import type { Fs } from '../ports.ts';
import type { LintConfigInput, PlannedLintConfig } from './types.ts';

export const planLintConfig: (
  input: LintConfigInput,
  fs: Fs,
) => Promise<readonly PlannedLintConfig[]> = notImplemented;
