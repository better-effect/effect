import { notImplemented } from '@better-effect/kernel';
import type { Fs } from '../ports.ts';
import type { LintConfigInput, LintToolUse } from './types.ts';

export const detectLintTools: (input: LintConfigInput, fs: Fs) => Promise<readonly LintToolUse[]> =
  notImplemented;
