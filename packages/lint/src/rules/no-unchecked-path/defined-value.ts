import { nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import {
  arrayShapeOf,
  entriesOf,
  NO_KEYS,
  positionOf,
  selectionOf,
  splitSelection,
  sureLengthOf,
} from './array-selection.ts';
import type { Keys, Selector } from './array-selection.ts';
import { aliasOf, bare, keyName } from './user-sources.ts';
import type { FileReading } from './user-sources.ts';

const DEFINED_TYPES: ReadonlySet<string> = new Set([
  'Literal',
  'TemplateLiteral',
  'BinaryExpression',
  'ArrayExpression',
  'ObjectExpression',
]);

interface Selected {
  readonly element: unknown;
}

function propertyOf(object: NodeRecord, key: Selector): Selected | undefined {
  if (object['type'] !== 'ObjectExpression' || typeof key !== 'string') return undefined;
  for (const property of nodesOf(object['properties']).toReversed()) {
    const name = property['type'] === 'Property' ? keyName(property) : undefined;
    if (name === undefined) return undefined;
    if (name === key) return { element: property['value'] };
  }
  return undefined;
}

interface Check {
  readonly reading: FileReading;
  readonly calls: ReadonlySet<NodeRecord>;
}

function isDefinedEntry(check: Check, array: NodeRecord, keys: Keys): boolean {
  const { spans, hasKey, key, rest } = splitSelection(keys);
  if (!hasKey) return true;
  const position = positionOf(key);
  if (position === undefined || (typeof key === 'string' && position < 0)) return false;
  const shape = arrayShapeOf(check.reading, array);
  const length = sureLengthOf(shape, spans);
  const isPresent = position < 0 ? -position <= length : position < length;
  return (
    isPresent &&
    entriesOf(shape, spans, position).every(
      ({ element, isUnknownSpread }) => !isUnknownSpread && isDefinedIn(check, element, rest),
    )
  );
}

function isDefinedResult(check: Check, call: NodeRecord, keys: Keys): boolean {
  const callee = bare(call['callee']);
  if (callee?.['type'] !== 'MemberExpression' || check.calls.has(call)) return false;
  const selection = selectionOf(check.reading, call, keys);
  if (selection === NO_KEYS) return false;
  const calls = new Set(check.calls).add(call);
  return isDefinedIn({ reading: check.reading, calls }, callee['object'], selection);
}

function isDefinedIn(check: Check, value: unknown, keys: Keys): boolean {
  const target = aliasOf(check.reading, value);
  if (target === undefined) return false;
  if (target['type'] === 'CallExpression') return isDefinedResult(check, target, keys);
  if (keys.length === 0) return DEFINED_TYPES.has(String(target['type']));
  if (target['type'] === 'ArrayExpression') return isDefinedEntry(check, target, keys);
  const [key, ...rest] = keys;
  const found = propertyOf(target, key);
  return found !== undefined && isDefinedIn(check, found.element, rest);
}

export function isDefined(reading: FileReading, value: unknown, keys: Keys): boolean {
  return isDefinedIn({ reading, calls: new Set() }, value, keys);
}
