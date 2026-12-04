import { isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

const PROTOTYPE_KEY = '__proto__';

function staticKeyOf(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key)) return undefined;
  if (key['type'] === 'Literal') return String(key['value']);
  if (key['type'] === 'Identifier' && property['computed'] !== true) return String(key['name']);
  return undefined;
}

function isPlainInitializer(property: NodeRecord): boolean {
  return (
    property['kind'] === 'init' &&
    property['computed'] !== true &&
    property['method'] !== true &&
    property['shorthand'] !== true
  );
}

function writtenKeyOf(property: NodeRecord): string | undefined {
  const key = staticKeyOf(property);
  return key === PROTOTYPE_KEY && isPlainInitializer(property) ? undefined : key;
}

function entriesOf(object: NodeRecord): readonly NodeRecord[] {
  const properties = object['properties'];
  return Array.isArray(properties) ? (properties as readonly unknown[]).filter(isRecord) : [];
}

function writtenKeys(entry: NodeRecord): readonly string[] {
  if (entry['type'] === 'SpreadElement') {
    const spread = entry['argument'];
    if (!isRecord(spread) || spread['type'] !== 'ObjectExpression') return [];
    return entriesOf(spread).flatMap(writtenKeys);
  }
  const key = writtenKeyOf(entry);
  return key === undefined ? [] : [key];
}

function survives(property: NodeRecord, key: string): boolean {
  const map = parentOf(property);
  if (map === undefined) return false;
  const [start] = rangeOf(property);
  return !entriesOf(map).some(
    (entry) => rangeOf(entry)[0] > start && writtenKeys(entry).includes(key),
  );
}

export function isStoredFactory(factory: NodeRecord): boolean {
  if (factory['generator'] === true) return false;
  const property = parentOf(factory);
  if (property === undefined || property['kind'] !== 'init') return false;
  const key = writtenKeyOf(property);
  return key !== undefined && survives(property, key);
}
