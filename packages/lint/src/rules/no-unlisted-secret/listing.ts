import { isRecord, nodesOf, rangeOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { hasOpaqueKey, hasSpread, objectProperty } from '../../kit/options.ts';
import { listOf } from '../../kit/node-guards.ts';

export type SecretsListing =
  | { readonly kind: 'unknown' }
  | { readonly kind: 'missing'; readonly call: NodeRecord }
  | { readonly kind: 'empty-object'; readonly object: NodeRecord }
  | { readonly kind: 'object'; readonly object: NodeRecord }
  | {
      readonly kind: 'list';
      readonly array: NodeRecord;
      readonly paths: readonly (readonly string[])[];
    };

function elementsOf(array: NodeRecord): readonly unknown[] {
  const elements = array['elements'];
  return listOf(elements);
}

function readPaths(array: NodeRecord): readonly (readonly string[])[] | undefined {
  const paths: (readonly string[])[] = [];
  for (const element of elementsOf(array)) {
    if (!isRecord(element) || element['type'] !== 'ArrayExpression') return undefined;
    const keys: string[] = [];
    for (const key of elementsOf(element)) {
      const text = stringTextOf(key);
      if (text === undefined) return undefined;
      keys.push(text);
    }
    paths.push(keys);
  }
  return paths;
}

function absentListing(options: NodeRecord): SecretsListing {
  const properties = options['properties'];
  return Array.isArray(properties) && properties.length === 0
    ? { kind: 'empty-object', object: options }
    : { kind: 'object', object: options };
}

function valueListing(value: unknown): SecretsListing {
  if (!isRecord(value) || value['type'] !== 'ArrayExpression') return { kind: 'unknown' };
  const paths = readPaths(value);
  return paths === undefined ? { kind: 'unknown' } : { kind: 'list', array: value, paths };
}

export function readListing(call: NodeRecord): SecretsListing {
  const args = call['arguments'];
  const list: readonly unknown[] = listOf(args);
  if (list.length < 3) return { kind: 'missing', call };
  const options = list[2];
  if (!isRecord(options) || options['type'] !== 'ObjectExpression') return { kind: 'unknown' };
  if (hasSpread(options) || hasOpaqueKey(options)) return { kind: 'unknown' };
  const property = objectProperty(options, 'secrets');
  return property === undefined ? absentListing(options) : valueListing(property['value']);
}

export function isListed(listing: SecretsListing, path: readonly string[]): boolean {
  if (listing.kind !== 'list') return false;
  return listing.paths.some(
    (entry) => entry.length === path.length && entry.every((key, index) => key === path[index]),
  );
}

export function pathLiteral(path: readonly string[]): string {
  const quoted = path.map((key) => `'${key.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`);
  return `[${quoted.join(', ')}]`;
}

export interface TextEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export function editFor(listing: SecretsListing, path: readonly string[]): TextEdit | undefined {
  const literal = pathLiteral(path);
  switch (listing.kind) {
    case 'unknown':
      return undefined;
    case 'missing': {
      const args = listing.call['arguments'];
      const last: unknown = listOf(args).at(-1);
      if (!isRecord(last)) return undefined;
      const end = rangeOf(last)[1];
      return { range: [end, end], text: `, { secrets: [${literal}] }` };
    }
    case 'empty-object':
      return { range: rangeOf(listing.object), text: `{ secrets: [${literal}] }` };
    case 'object': {
      const properties = nodesOf(listing.object['properties']);
      const last = properties[properties.length - 1];
      if (last === undefined) return undefined;
      const end = rangeOf(last)[1];
      return { range: [end, end], text: `, secrets: [${literal}]` };
    }
    case 'list': {
      const elements = elementsOf(listing.array);
      const last = elements.at(-1);
      if (!isRecord(last)) return { range: rangeOf(listing.array), text: `[${literal}]` };
      const end = rangeOf(last)[1];
      return { range: [end, end], text: `, ${literal}` };
    }
    default:
      return listing satisfies never;
  }
}
