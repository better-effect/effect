import path from 'node:path';
import { isRecord, isString } from '@better-effect/kernel/guards';

const KEY = 'publicEntries';

function isSourceFile(value: unknown): value is string {
  return (
    isString(value) &&
    value.endsWith('.ts') &&
    !path.posix.isAbsolute(value) &&
    path.posix.normalize(value) === value &&
    !value.startsWith('../')
  );
}

export function publicEntriesIn(
  root: unknown,
  problems: string[],
): { readonly publicEntries?: string } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const file = root[KEY];
  if (isSourceFile(file)) return { publicEntries: file };
  problems.push(KEY);
  return {};
}
