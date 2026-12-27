import type { Symbol as TsSymbol, Type } from 'typescript';
import {
  asNode,
  descendantsInOrder,
  isInside,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  programOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isWriteOnly } from '../../kit/platform-globals.ts';
import type { TypedServices } from '../../kit/typed.ts';

interface Reach {
  readonly names: ReadonlySet<string | undefined>;
  readonly isOpen: boolean;
}

interface MemberUse {
  readonly node: NodeRecord;
  readonly symbol: TsSymbol;
}

const MEMBER_TYPES: ReadonlySet<string> = new Set([
  'AccessorProperty',
  'MethodDefinition',
  'PropertyDefinition',
  'TSParameterProperty',
]);

const NAME_TYPES: ReadonlySet<string> = new Set(['Identifier', 'PrivateIdentifier']);

function isPrivateName(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'PrivateIdentifier';
}

function isPrivateMember(node: NodeRecord): boolean {
  if (!MEMBER_TYPES.has(String(node['type'])) || node['kind'] === 'constructor') return false;
  return node['accessibility'] === 'private' || isPrivateName(node['key']);
}

function isSetter(node: NodeRecord): boolean {
  return node['kind'] === 'set' || node['type'] === 'AccessorProperty';
}

function memberNameOf({ computed, key, parameter }: NodeRecord): string | undefined {
  if (computed === true) return undefined;
  const name = parameter ?? key;
  return nameOrValueOf(isRecord(name) && isRecord(name['left']) ? name['left'] : name);
}

function reachOf(call: NodeRecord, result: NodeRecord): Reach {
  const nodes = nodesOf(call['arguments'])
    .flatMap((node) => [node, ...descendantsInOrder(node)])
    .filter((node) => !isInside(node, result));
  const named = nodes.filter((node) => NAME_TYPES.has(String(node['type'])));
  return {
    names: new Set(named.map(nameOrValueOf)),
    isOpen: nodes.some((node) => node['type'] === 'ObjectPattern' || node['computed'] === true),
  };
}

function canReach({ names, isOpen }: Reach, member: NodeRecord): boolean {
  const name = memberNameOf(member);
  return isOpen || name === undefined || names.has(name);
}

function symbolsAt({ checker, toTsNode }: TypedServices, name: unknown): readonly TsSymbol[] {
  const symbol = isRecord(name) ? checker.getSymbolAtLocation(toTsNode(asNode(name))) : undefined;
  return symbol === undefined ? [] : [symbol];
}

function typeAt({ checker, toTsNode }: TypedServices, node: NodeRecord): Type {
  return checker.getTypeAtLocation(toTsNode(asNode(node)));
}

function keyNamesOf(type: Type): readonly string[] {
  return (type.isUnion() ? type.types : [type]).flatMap((one) => {
    if (one.isStringLiteral() || one.isNumberLiteral()) return [String(one.value)];
    return 'escapedName' in one ? [String(one.escapedName)] : [];
  });
}

function propertiesOf(
  { checker }: TypedServices,
  type: Type,
  names: readonly string[],
): readonly TsSymbol[] {
  return checker
    .getPropertiesOfType(checker.getNonNullableType(type))
    .filter((property) => names.includes(property.getName()));
}

function entryNamesOf(services: TypedServices, { computed, key }: NodeRecord): readonly string[] {
  if (!isRecord(key)) return [];
  if (computed === true) return keyNamesOf(typeAt(services, key));
  return [String(key['name'] ?? key['value'])];
}

function patternSymbolsOf(services: TypedServices, pattern: NodeRecord): readonly TsSymbol[] {
  const parent = parentOf(pattern);
  const value = parent?.['type'] === 'AssignmentExpression' ? parent['right'] : undefined;
  const source = typeAt(services, isRecord(value) ? value : pattern);
  return nodesOf(pattern['properties']).flatMap((entry) =>
    propertiesOf(services, source, entryNamesOf(services, entry)),
  );
}

function memberSymbolsOf(services: TypedServices, member: NodeRecord): readonly TsSymbol[] {
  const { computed, object, property } = member;
  if (computed !== true) return symbolsAt(services, property);
  if (!isRecord(object) || !isRecord(property)) return [];
  return propertiesOf(services, typeAt(services, object), keyNamesOf(typeAt(services, property)));
}

function symbolsUsedBy(services: TypedServices, node: NodeRecord): readonly TsSymbol[] {
  switch (node['type']) {
    case 'MemberExpression':
      return memberSymbolsOf(services, node);
    case 'TSQualifiedName':
      return symbolsAt(services, node['right']);
    case 'BinaryExpression':
      return isPrivateName(node['left']) ? symbolsAt(services, node['left']) : [];
    case 'ObjectPattern':
      return patternSymbolsOf(services, node);
    default:
      return [];
  }
}

function membersReadBy(
  services: TypedServices,
  members: readonly NodeRecord[],
  { node, symbol }: MemberUse,
): readonly NodeRecord[] {
  const declarations: readonly unknown[] = symbol.declarations ?? [];
  const own = members.filter((member) => declarations.includes(services.toTsNode(asNode(member))));
  const isWrite = node['type'] === 'MemberExpression' && isWriteOnly(node);
  if (own.some((member) => isInside(node, member)) || (isWrite && !own.some(isSetter))) return [];
  return own;
}

export function strandsPrivateMember(
  services: TypedServices,
  call: NodeRecord,
  result: NodeRecord,
): boolean {
  const nodes = descendantsInOrder(programOf(call) ?? call);
  const members = nodes.filter((node) => isPrivateMember(node) && !isInside(node, call));
  const reach = reachOf(call, result);
  const reachable = members.filter((member) => canReach(reach, member));
  if (reachable.length === 0) return false;
  const read = new Set(
    nodes
      .filter((node) => isInside(node, result) || !isInside(node, call))
      .flatMap((node) => symbolsUsedBy(services, node).map((symbol) => ({ node, symbol })))
      .flatMap((use) => membersReadBy(services, members, use)),
  );
  return reachable.some((member) => !read.has(member));
}
