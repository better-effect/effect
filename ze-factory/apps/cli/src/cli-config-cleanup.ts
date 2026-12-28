import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_CLEANUP } from '@better-effect/zf-model';
import type { CleanupConfig } from '@better-effect/zf-model';
import { wholeIn } from './cli-config-tuning.ts';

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
  const { removeMerged = DEFAULT_CLEANUP.removeMerged } = section;
  const passSeconds = wholeIn(section, 'passSeconds', 0, 0);
  if (!isBoolean(removeMerged)) problems.push('cleanup.removeMerged');
  if (passSeconds === undefined) problems.push('cleanup.passSeconds');
  if (!isBoolean(removeMerged) || passSeconds === undefined) return {};
  return { cleanup: { removeMerged, ...(passSeconds === 0 ? {} : { passSeconds }) } };
}
