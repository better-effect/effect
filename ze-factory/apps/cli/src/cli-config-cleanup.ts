import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_CLEANUP } from '@better-effect/zf-model';
import type { CleanupConfig } from '@better-effect/zf-model';

export function cleanupIn(
  root: Record<string, unknown>,
  problems: string[],
): { readonly cleanup?: CleanupConfig } {
  if (!Object.hasOwn(root, 'cleanup')) return {};
  const section = root['cleanup'];
  if (!isRecord(section)) {
    problems.push('cleanup');
    return {};
  }
  if (!Object.hasOwn(section, 'removeMerged')) return { cleanup: DEFAULT_CLEANUP };
  const removeMerged = section['removeMerged'];
  if (!isBoolean(removeMerged)) {
    problems.push('cleanup.removeMerged');
    return {};
  }
  return { cleanup: { removeMerged } };
}
