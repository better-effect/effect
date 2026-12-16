import type { Locations } from './model.ts';

const SINGLE_FLAGS: readonly string[] = Object.freeze(['--allow', '--packages', '--mapping']);
const LIST_FLAGS: readonly string[] = Object.freeze(['--docs', '--generated']);
const JSON_FLAG = '--json';

export const LOCATIONS_USAGE =
  'usage: banned-words --allow <file> --packages <folder> --mapping <folder> [--docs <folder>]... [--generated <folder>]... [--json]';

export interface ParsedArgs {
  readonly locations: Locations;
  readonly json: boolean;
}

interface Collected {
  readonly values: Map<string, string[]>;
  json: boolean;
}

function collect(args: readonly string[]): Collected | string {
  const collected: Collected = { values: new Map(), json: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === JSON_FLAG) {
      collected.json = true;
      continue;
    }
    if (!SINGLE_FLAGS.includes(arg) && !LIST_FLAGS.includes(arg)) return `unknown option: ${arg}`;
    const value = args[index + 1];
    if (value === undefined || value === '') return `missing value for ${arg}`;
    collected.values.set(arg, [...(collected.values.get(arg) ?? []), value]);
    index += 1;
  }
  return collected;
}

export function locationsOf(args: readonly string[]): ParsedArgs | string {
  const collected = collect(args);
  if (typeof collected === 'string') return collected;
  const last = (flag: string): string | undefined => collected.values.get(flag)?.at(-1);
  const allowList = last('--allow');
  const packages = last('--packages');
  const mapping = last('--mapping');
  if (allowList === undefined || packages === undefined || mapping === undefined) {
    return LOCATIONS_USAGE;
  }
  const docs = collected.values.get('--docs') ?? [];
  const generated = collected.values.get('--generated') ?? [];
  return { locations: { allowList, packages, mapping, docs, generated }, json: collected.json };
}
