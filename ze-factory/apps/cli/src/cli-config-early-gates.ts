import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_EARLY_GATES } from '@better-effect/zf-model';
import type { EarlyGatesConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'earlyGates';

export function earlyGatesIn(
  root: unknown,
  problems: string[],
): { readonly earlyGates?: EarlyGatesConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const enabled = Object.hasOwn(section, 'enabled')
    ? section['enabled']
    : DEFAULT_EARLY_GATES.enabled;
  if (isBoolean(enabled)) return { earlyGates: { enabled } };
  problems.push(`${KEY}.enabled`);
  return { earlyGates: DEFAULT_EARLY_GATES };
}
