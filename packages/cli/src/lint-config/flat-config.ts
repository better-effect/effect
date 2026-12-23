import { notImplemented } from '@better-effect/kernel';
import type { LintConfigPlan, LintConfigWants } from './types.ts';

export const planFlatConfig: (
  text: string | undefined,
  file: string,
  wants: LintConfigWants,
) => LintConfigPlan = notImplemented;
