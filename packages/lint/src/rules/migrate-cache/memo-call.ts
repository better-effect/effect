import { emittedName } from '../../kit/emitted-names.ts';
import { isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { lookupKeyType } from './lookup-key.ts';
import { ttlText } from './ttl.ts';
import { isFunctionExpression, propertyName, textOf } from './cache-file.ts';
import type { CacheFile, MakeMember } from './cache-file.ts';

export const DEFAULT_KEY_PARAM = 'k';

function lookupParts(
  lookup: NodeRecord,
  file: CacheFile,
): { readonly lookup: string; readonly key: string | undefined } | undefined {
  if (isFunctionExpression(lookup)) {
    const params = nodesOf(lookup['params']);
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

export type MakeProblem =
  | { readonly kind: 'shape' }
  | { readonly kind: 'ttl'; readonly value: NodeRecord };

export const SHAPE_PROBLEM: MakeProblem = Object.freeze({ kind: 'shape' });

type OptionEntry =
  | MakeProblem
  | { readonly kind: 'lookup'; readonly value: NodeRecord }
  | { readonly kind: 'part'; readonly text: string }
  | { readonly kind: 'skip' };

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

function optionParts(
  options: NodeRecord,
  member: MakeMember,
  lookup: NodeRecord | undefined,
  file: CacheFile,
): { readonly lookup: NodeRecord | undefined; readonly parts: readonly string[] } | MakeProblem {
  let found = lookup;
  const parts: string[] = [];
  for (const property of nodesOf(options['properties'])) {
    const entry = optionEntry(property, member, file);
    if (entry.kind === 'shape' || entry.kind === 'ttl') return entry;
    if (entry.kind === 'lookup') found = entry.value;
    if (entry.kind === 'part') parts.push(entry.text);
  }
  return { lookup: found, parts };
}

interface MemoCall {
  readonly lookup: string;
  readonly parts: readonly string[];
  readonly multiline: boolean;
}

export function memoCallOf(
  node: NodeRecord,
  member: MakeMember,
  file: CacheFile,
): MemoCall | MakeProblem {
  const args = nodesOf(node['arguments']);
  const options = makeOptions(args, member);
  if (options === undefined) return SHAPE_PROBLEM;
  const read = optionParts(options, member, member === 'make' ? undefined : args[0], file);
  if ('kind' in read) return read;
  const converted = read.lookup === undefined ? undefined : lookupParts(read.lookup, file);
  if (converted === undefined) return SHAPE_PROBLEM;
  const parts = converted.key === undefined ? read.parts : [`key: ${converted.key}`, ...read.parts];
  return { lookup: converted.lookup, parts, multiline: textOf(file, options).includes('\n') };
}

export function memoText(file: CacheFile, call: MemoCall, indent: string): string {
  const body = call.multiline
    ? `{\n${call.parts.map((part) => `${indent}  ${part},\n`).join('')}${indent}}`
    : `{ ${call.parts.join(', ')} }`;
  return `${emittedName(file.sourceCode, 'memo')}(${call.lookup}, ${body})`;
}
