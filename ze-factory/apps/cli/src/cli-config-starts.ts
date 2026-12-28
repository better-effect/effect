import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import type { DirectorConfig } from '@better-effect/zf-model';

type Starts = Pick<DirectorConfig, 'dropEmptyHooks' | 'leanPnpm' | 'skipMatchedInstall'>;

const KEYS: readonly (keyof Starts)[] = Object.freeze([
  'leanPnpm',
  'dropEmptyHooks',
  'skipMatchedInstall',
]);

export function startsIn(root: unknown, problems: string[]): Starts {
  const found: Partial<Record<keyof Starts, boolean>> = {};
  if (!isRecord(root)) return found;
  for (const key of KEYS.filter((each) => Object.hasOwn(root, each))) {
    const value = root[key];
    if (isBoolean(value)) found[key] = value;
    else problems.push(key);
  }
  return found;
}
