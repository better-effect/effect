import { claudeHarness } from '@better-effect/zf-harness-claude';
import { codexHarness } from '@better-effect/zf-harness-codex';
import type { HarnessFactory } from '@better-effect/zf-harness-contract';
import { grokHarness } from '@better-effect/zf-harness-grok';
import { opencodeHarness } from '@better-effect/zf-harness-opencode';

export const HARNESSES: readonly HarnessFactory[] = Object.freeze([
  claudeHarness,
  codexHarness,
  opencodeHarness,
  grokHarness,
]);
