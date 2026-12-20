import { claudeHarness } from '@better-effect/zf-harness-claude/internal/claude.ts';
import { codexHarness } from '@better-effect/zf-harness-codex/internal/codex.ts';
import type { HarnessFactory } from '@better-effect/zf-harness-contract/internal/contract.ts';
import { grokHarness } from '@better-effect/zf-harness-grok/internal/grok.ts';
import { opencodeHarness } from '@better-effect/zf-harness-opencode/internal/opencode.ts';

export const HARNESSES: readonly HarnessFactory[] = Object.freeze([
  claudeHarness,
  codexHarness,
  opencodeHarness,
  grokHarness,
]);
