import { isArray } from '@better-effect/kernel/guards';
import { isHarnessID } from '@better-effect/zf-model';
import type { ProfilesConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'profiles';

export function profilesIn(
  root: unknown,
  problems: string[],
): { readonly profiles?: ProfilesConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const found = section['harnesses'] === undefined ? [] : section['harnesses'];
  const names = isArray(found) ? found.filter(isHarnessID) : [];
  if (isArray(found) && names.length === found.length && new Set(names).size === names.length) {
    return { profiles: { harnesses: names } };
  }
  problems.push(`${KEY}.harnesses`);
  return {};
}
