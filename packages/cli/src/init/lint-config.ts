import { notImplemented } from '@better-effect/kernel';
import type { LeftOutRule } from '@better-effect/lint';

export interface StrictLintConfigPlan {
  readonly tier: 'strict';
  readonly text: string;
  readonly evidence: readonly string[];
  readonly leftOut: readonly LeftOutRule[];
}

export const planStrictLintConfig: (directory: string) => StrictLintConfigPlan = notImplemented;
