import { notImplemented } from '@better-effect/kernel';
import type { LintConfigPlan, LintConfigWants } from './types.ts';

export const planOxlint: (text: string | undefined, wants: LintConfigWants) => LintConfigPlan =
  notImplemented;
