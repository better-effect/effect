import type { OtelTarget } from '@better-effect/zf-harness-contract/otel';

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
