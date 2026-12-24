import { isRecord } from '@better-effect/kernel/guards';

export function sectionRecordIn(
  root: unknown,
  key: string,
  problems: string[],
): Record<string, unknown> | undefined {
  if (!isRecord(root) || !Object.hasOwn(root, key)) return undefined;
  const section = root[key];
  if (isRecord(section)) return section;
  problems.push(key);
  return undefined;
}
