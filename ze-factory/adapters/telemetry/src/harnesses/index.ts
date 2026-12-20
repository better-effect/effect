import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { claudeTelemetry } from './claude/index.ts';
import { codexTelemetry } from './codex/index.ts';
import { grokTelemetry } from './grok/index.ts';
import { opencodeTelemetry } from './opencode/index.ts';

export const HARNESS_TELEMETRY: readonly HarnessTelemetry[] = Object.freeze([
  claudeTelemetry,
  codexTelemetry,
  opencodeTelemetry,
  grokTelemetry,
]);
