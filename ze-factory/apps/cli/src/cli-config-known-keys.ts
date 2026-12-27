import { isRecord, isRecordOrArray } from '@better-effect/kernel/guards';
import { knownKeys } from './cli-config-known-table.ts';
import type { KeyTable } from './cli-config-known-table.ts';

type Plain = boolean | number | string | null | undefined | readonly Plain[];
type KnownEntry<Value> = [Value] extends [Plain]
  ? 'value'
  : Value extends readonly (infer Item)[]
    ? 'own-reader' | { readonly each: KnownKeys<Item> }
    : string extends keyof Value
      ? 'own-reader' | { readonly each: KnownKeys<Value[keyof Value]> }
      : 'own-reader' | { readonly keys: KnownKeys<Value> };

export type KnownKeys<Section> = {
  readonly [Key in keyof Section]-?: KnownEntry<NonNullable<Section[Key]>>;
};

function unknownIn(source: unknown, table: KeyTable, path: string): readonly string[] {
  if (!isRecord(source)) return [];
  return Object.entries(source).flatMap(([key, value]) => {
    const at = `${path}${key}`;
    const entry = Object.hasOwn(table, key) ? table[key] : undefined;
    if (entry === undefined) return [`${at} (an unknown key)`];
    if (typeof entry === 'string') return [];
    if ('keys' in entry) return unknownIn(value, entry.keys, `${at}.`);
    const items = isRecordOrArray(value) ? Object.entries(value) : [];
    return items.flatMap(([name, item]) => unknownIn(item, entry.each, `${at}.${name}.`));
  });
}

export function unknownKeysIn(root: unknown): readonly string[] {
  return unknownIn(root, knownKeys(), '');
}

const LIST_CHARS_SAFE_TO_ESCAPE = 2 ** 26;

export function shownList(problems: readonly string[]): string {
  const shown: string[] = [];
  let room = LIST_CHARS_SAFE_TO_ESCAPE;
  for (const problem of problems) {
    if (problem.length > room) break;
    shown.push(problem);
    room -= problem.length + 2;
  }
  const more = problems.length - shown.length;
  if (more === 0) return shown.join(', ');
  return shown.length === 0
    ? `${String(more)} names too long to show`
    : `${shown.join(', ')}, and ${String(more)} more`;
}
