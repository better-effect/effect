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
  const preferred = ids.flatMap((id) => targets.filter((target) => target.id === id));
  const rest = targets.filter((target) => !ids.includes(target.id));
  return [...preferred, ...rest];
}
