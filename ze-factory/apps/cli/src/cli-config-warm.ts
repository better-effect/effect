import { isArray, isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_WARM_START, isHarnessID } from '@better-effect/zf-model';
import type { HarnessID, WarmStartConfig } from '@better-effect/zf-model';

export function harnessListOf(found: unknown): readonly HarnessID[] | undefined {
  if (!isArray(found)) return undefined;
  const names: HarnessID[] = [];
  for (const item of found) {
    if (!isHarnessID(item) || names.includes(item)) return undefined;
    names.push(item);
  }
  return names;
}

function harnessesIn(section: Record<string, unknown>): readonly HarnessID[] | undefined {
  return Object.hasOwn(section, 'harnesses')
    ? harnessListOf(section['harnesses'])
    : DEFAULT_WARM_START.harnesses;
}

function flagIn(
  section: Record<string, unknown>,
  key: 'enabled' | 'reviewTrees',
): boolean | undefined {
  if (!Object.hasOwn(section, key)) return DEFAULT_WARM_START[key] ?? false;
  const found = section[key];
  return isBoolean(found) ? found : undefined;
}

export function warmStartIn(root: Record<string, unknown>, problems: string[]): WarmStartConfig {
  if (!Object.hasOwn(root, 'warmStart')) return DEFAULT_WARM_START;
  const section = root['warmStart'];
  if (!isRecord(section)) {
    problems.push('warmStart');
    return DEFAULT_WARM_START;
  }
  const enabled = flagIn(section, 'enabled');
  const reviewTrees = flagIn(section, 'reviewTrees');
  const harnesses = harnessesIn(section);
  if (enabled === undefined) problems.push('warmStart.enabled');
  if (harnesses === undefined) problems.push('warmStart.harnesses');
  if (reviewTrees === undefined) problems.push('warmStart.reviewTrees');
  return {
    enabled: enabled ?? DEFAULT_WARM_START.enabled,
    harnesses: harnesses ?? DEFAULT_WARM_START.harnesses,
    ...(reviewTrees === true ? { reviewTrees } : {}),
  };
}
