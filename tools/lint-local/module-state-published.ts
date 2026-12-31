import type { Context } from '@oxlint/plugins';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';

export const DEFAULT_EXPORT_NAME = 'default';

export function publishedNames(context: Context): ReadonlySet<string> {
  const [option] = context.options;
  const listed: unknown = isRecord(option) ? option['publicExports'] : undefined;
  if (!isRecord(listed)) return new Set();
  const linted = context.filename.replaceAll('\\', '/');
  const file = Object.keys(listed).find((key) => linted === key || linted.endsWith(`/${key}`));
  const names = file === undefined ? undefined : listed[file];
  return new Set(isArray(names) ? names.filter(isString) : []);
}
