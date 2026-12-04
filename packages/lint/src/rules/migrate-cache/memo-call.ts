import { emittedName } from '../../kit/emitted-names.ts';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { lookupKeyType } from './lookup-key.ts';
import { ttlText } from './ttl.ts';
import { isFunctionExpression, propertyName, textOf } from './cache-file.ts';
import type { CacheFile, MakeMember } from './cache-file.ts';

/** Parameter name of the generated `key` function when the lookup does not name one. */
export const DEFAULT_KEY_PARAM = 'k';

/** Lookup text for `memo` (function references are wrapped, their key typed from the referenced function) and its key option, or undefined when no key can be built. */
function lookupParts(
  lookup: NodeRecord,
  file: CacheFile,
): { readonly lookup: string; readonly key: string | undefined } | undefined {
  if (isFunctionExpression(lookup)) {
    const params = lookup['params'] as readonly NodeRecord[];
    const only = params[0];
    if (params.length === 0) return { lookup: textOf(file, lookup), key: undefined };
    if (params.length !== 1 || only?.['type'] !== 'Identifier') return undefined;
    const name = String(only['name']);
    return { lookup: textOf(file, lookup), key: `(${name}) => ${name}` };
  }
  const type = lookupKeyType(lookup, DEFAULT_KEY_PARAM);
  if (type === undefined) return undefined;
  return {
    lookup: `(${DEFAULT_KEY_PARAM}: ${type}) => ${textOf(file, lookup)}(${DEFAULT_KEY_PARAM})`,
    key: `(${DEFAULT_KEY_PARAM}) => ${DEFAULT_KEY_PARAM}`,
  };
}

/** Why a construction cannot become `memo`: its shape, or a time to live that cannot be read (reported on `value`). */
export type MakeProblem =
  | { readonly kind: 'shape' }
  | { readonly kind: 'ttl'; readonly value: NodeRecord };

/** The problem of a construction whose shape has no `memo` form. */
export const SHAPE_PROBLEM: MakeProblem = Object.freeze({ kind: 'shape' });

/** What one option entry contributes: the lookup, an option part, nothing, or a problem. */
type OptionEntry =
  | MakeProblem
  | { readonly kind: 'lookup'; readonly value: NodeRecord }
  | { readonly kind: 'part'; readonly text: string }
  | { readonly kind: 'skip' };

/** The options object of `Cache.make(options)` / `Cache.makeWith(lookup, options)`; undefined for any other shape. */
function makeOptions(args: readonly NodeRecord[], member: MakeMember): NodeRecord | undefined {
  const isMake = member === 'make';
  const options = isMake ? args[0] : args[1];
  if (args.length !== (isMake ? 1 : 2) || options?.['type'] !== 'ObjectExpression') {
    return undefined;
  }
  return args.some((arg) => arg['type'] === 'SpreadElement') ? undefined : options;
}

function optionEntry(property: NodeRecord, member: MakeMember, file: CacheFile): OptionEntry {
  const name = propertyName(property);
  const value = property['value'];
  if (name === undefined || !isRecord(value)) return SHAPE_PROBLEM;
  if (member === 'make' && name === 'lookup') return { kind: 'lookup', value };
  if (name === 'timeToLive') {
    const ttl = ttlText(file.sourceCode, value, file.bindings);
    return ttl === undefined ? { kind: 'ttl', value } : { kind: 'part', text: `ttl: ${ttl}` };
  }
  if (name === 'capacity') return { kind: 'part', text: textOf(file, property) };
  return name === 'requireServicesAt' ? { kind: 'skip' } : SHAPE_PROBLEM;
}

/** The lookup and `memo` option parts of a construction's options, in source order, or the first problem. */
function optionParts(
  options: NodeRecord,
  member: MakeMember,
  lookup: NodeRecord | undefined,
  file: CacheFile,
): { readonly lookup: NodeRecord | undefined; readonly parts: readonly string[] } | MakeProblem {
  let found = lookup;
  const parts: string[] = [];
  for (const property of options['properties'] as readonly NodeRecord[]) {
    const entry = optionEntry(property, member, file);
    if (entry.kind === 'shape' || entry.kind === 'ttl') return entry;
    if (entry.kind === 'lookup') found = entry.value;
    if (entry.kind === 'part') parts.push(entry.text);
  }
  return { lookup: found, parts };
}

/** The pieces of the `memo(...)` call a construction becomes. */
interface MemoCall {
  readonly lookup: string;
  readonly parts: readonly string[];
  readonly multiline: boolean;
}

/** The `memo` call a construction becomes, or why it cannot become one. */
export function memoCallOf(
  node: NodeRecord,
  member: MakeMember,
  file: CacheFile,
): MemoCall | MakeProblem {
  const args = node['arguments'] as readonly NodeRecord[];
  const options = makeOptions(args, member);
  if (options === undefined) return SHAPE_PROBLEM;
  const read = optionParts(options, member, member === 'make' ? undefined : args[0], file);
  if ('kind' in read) return read;
  const converted = read.lookup === undefined ? undefined : lookupParts(read.lookup, file);
  if (converted === undefined) return SHAPE_PROBLEM;
  const parts = converted.key === undefined ? read.parts : [`key: ${converted.key}`, ...read.parts];
  return { lookup: converted.lookup, parts, multiline: textOf(file, options).includes('\n') };
}

/** Text of the `memo(...)` call, with one option per line at `indent` when the old options spanned lines. */
export function memoText(file: CacheFile, call: MemoCall, indent: string): string {
  const body = call.multiline
    ? `{\n${call.parts.map((part) => `${indent}  ${part},\n`).join('')}${indent}}`
    : `{ ${call.parts.join(', ')} }`;
  return `${emittedName(file.sourceCode, 'memo')}(${call.lookup}, ${body})`;
}
