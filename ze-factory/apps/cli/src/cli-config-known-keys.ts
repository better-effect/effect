import { isRecord, isRecordOrArray } from '@better-effect/kernel/guards';
import { knownKeys } from './cli-config-known-table.ts';
import type { KeyTable } from './cli-config-known-table.ts';

type Plain = boolean | number | string | null | undefined | readonly Plain[];
type KnownEntry<Value> = [Value] extends [Plain]
  ? 'value'
  : Value extends readonly (infer Item)[]
    ? 'own-reader' | { readonly each: KnownKeys<Item> }
    : string extends keyof Value
      ?
          | 'own-reader'
          | { readonly each: KnownKeys<Value[keyof Value]> }
          | { readonly keys: Readonly<Record<string, 'value'>> }
      : 'own-reader' | { readonly keys: KnownKeys<Value> };

export type KnownKeys<Section> = {
  readonly [Key in keyof Section as Exclude<Key, 'jobRights' | 'jobOptions'>]-?: KnownEntry<
    NonNullable<Section[Key]>
  >;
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

interface Named {
  readonly prefix: string;
  readonly names: string[];
}

function gatePrefixes(root: unknown): readonly string[] {
  const gates = isRecord(root) ? root['gates'] : undefined;
  if (!isRecord(gates)) return [];
  return Object.keys(gates)
    .map((name) => `gates.${name}.`)
    .toSorted((left, right) => right.length - left.length);
}

function textOf({ prefix, names }: Named): string {
  const joined = names.join(', ');
  return names.length === 1 ? `${prefix}${joined}` : `${prefix}{${joined}}`;
}

function compactList(problems: readonly string[], prefixes: readonly string[]): string {
  const entries: Named[] = [];
  const shared = new Map<string, Named>();
  let room = LIST_CHARS_SAFE_TO_ESCAPE;
  let more = 0;
  for (const problem of problems) {
    const prefix = prefixes.find((each) => problem.startsWith(each)) ?? '';
    const name = problem.slice(prefix.length);
    const open = shared.get(prefix);
    const cost = open === undefined ? problem.length + 4 : name.length + 2;
    if (cost > room) {
      more += 1;
      continue;
    }
    room -= cost;
    if (open !== undefined) {
      open.names.push(name);
      continue;
    }
    const entry = { prefix, names: [name] };
    entries.push(entry);
    if (prefix !== '') shared.set(prefix, entry);
  }
  if (entries.length === 0) return `${String(more)} names too long to show`;
  const shown = entries.map((entry) => textOf(entry)).join(', ');
  return more === 0 ? shown : `${shown}, and ${String(more)} more`;
}

export function shownList(problems: readonly string[], root: unknown): string {
  const length = problems.reduce((sum, problem) => sum + problem.length + 2, -2);
  return length <= LIST_CHARS_SAFE_TO_ESCAPE
    ? problems.join(', ')
    : compactList(problems, gatePrefixes(root));
}
