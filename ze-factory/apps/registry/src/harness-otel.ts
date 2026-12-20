import type { HarnessTelemetry, OtelTarget } from '@better-effect/zf-harness-contract/otel';
import {
  claudeTarget,
  claudeTelemetry,
} from '@better-effect/zf-harness-claude/internal/otel/index.ts';
import {
  codexTarget,
  codexTelemetry,
} from '@better-effect/zf-harness-codex/internal/otel/index.ts';
import { grokTarget, grokTelemetry } from '@better-effect/zf-harness-grok/internal/otel/index.ts';
import {
  opencodeTarget,
  opencodeTelemetry,
} from '@better-effect/zf-harness-opencode/internal/otel/index.ts';

export { claudeTarget, codexTarget, grokTarget, opencodeTarget };

export const OTEL_TARGETS: readonly OtelTarget[] = Object.freeze([
  claudeTarget,
  codexTarget,
  opencodeTarget,
  grokTarget,
]);

export const OTEL_ENTRIES: readonly HarnessTelemetry[] = Object.freeze([
  claudeTelemetry,
  codexTelemetry,
  opencodeTelemetry,
  grokTelemetry,
]);

export const SETUP_CHECK_ORDER: readonly string[] = Object.freeze([
  'claude',
  'codex',
  'grok',
  'opencode',
  't3',
]);

export const SETUP_INSTALL_ORDER: readonly string[] = Object.freeze([
  'claude',
  'codex',
  'opencode',
  't3',
  'grok',
]);

export function orderedTargets(
  ids: readonly string[],
  targets: readonly OtelTarget[],
): readonly OtelTarget[] {
  return ids.flatMap((id) => targets.filter((target) => target.id === id));
}
