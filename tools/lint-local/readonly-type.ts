import type { ESTree } from '@oxlint/plugins';

export type Protection = 'deep' | 'shallow' | 'unseen' | 'mutable';

export type Hides = (name: ESTree.Node) => boolean;

export type PartKey = string | number | undefined;

export const DEEP_TYPES: readonly string[] = Object.freeze([
  'TSBigIntKeyword',
  'TSBooleanKeyword',
  'TSLiteralType',
  'TSNeverKeyword',
  'TSNullKeyword',
  'TSNumberKeyword',
  'TSStringKeyword',
  'TSSymbolKeyword',
  'TSTemplateLiteralType',
  'TSUndefinedKeyword',
  'TSVoidKeyword',
]);

export const READONLY_CONTAINERS: readonly string[] = Object.freeze([
  'ReadonlyArray',
  'ReadonlyMap',
  'ReadonlySet',
]);

export const MUTABLE_CONTAINERS: readonly string[] = Object.freeze([
  'Array',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

export const READONLY_WRAPPER = 'Readonly';

function builtInName(type: ESTree.TSTypeReference, hides: Hides): string | undefined {
  const { typeName } = type;
  if (typeName.type !== 'Identifier' || hides(typeName)) return undefined;
  return typeName.name;
}

function argumentsOf(type: ESTree.TSTypeReference): readonly ESTree.TSType[] {
  return type.typeArguments?.params ?? [];
}

function elementOf(element: ESTree.TSTupleElement): ESTree.TSType {
  if (element.type === 'TSNamedTupleMember') return elementOf(element.elementType);
  if (element.type === 'TSOptionalType') return element.typeAnnotation;
  if (element.type !== 'TSRestType') return element;
  const rest = element.typeAnnotation;
  return rest.type === 'TSArrayType' ? rest.elementType : rest;
}

function memberTypesOf(member: ESTree.TSSignature): readonly ESTree.TSType[] {
  if (member.type !== 'TSPropertySignature' && member.type !== 'TSIndexSignature') return [];
  const type = member.typeAnnotation?.typeAnnotation;
  return type === undefined ? [] : [type];
}

function combined(levels: readonly Protection[]): Protection {
  if (levels.includes('mutable')) return 'mutable';
  if (levels.includes('unseen')) return 'unseen';
  return levels.includes('shallow') ? 'shallow' : 'deep';
}

function inside(levels: readonly Protection[]): Protection {
  if (levels.includes('mutable')) return 'mutable';
  return levels.every((level) => level === 'deep') ? 'deep' : 'shallow';
}

function insideAll(types: readonly ESTree.TSType[], hides: Hides): Protection {
  return inside(types.map((type) => typeProtection(type, hides)));
}

function isWritable(member: ESTree.TSSignature): boolean {
  return (
    (member.type === 'TSPropertySignature' || member.type === 'TSIndexSignature') &&
    !member.readonly
  );
}

function isSeenMember(member: ESTree.TSSignature): boolean {
  return memberTypesOf(member).length > 0;
}

function membersProtection(members: readonly ESTree.TSSignature[], hides: Hides): Protection {
  const level = insideAll(members.flatMap(memberTypesOf), hides);
  return level === 'deep' && !members.every(isSeenMember) ? 'shallow' : level;
}

function literalProtection(type: ESTree.TSTypeLiteral, hides: Hides): Protection {
  const { members } = type;
  if (members.some(isWritable)) return 'mutable';
  return members.length === 0 ? 'unseen' : membersProtection(members, hides);
}

function wrappedReference(type: ESTree.TSTypeReference, hides: Hides): Protection {
  const name = builtInName(type, hides);
  const given = argumentsOf(type);
  if (name !== undefined && MUTABLE_CONTAINERS.includes(name)) {
    return name === 'Array' ? insideAll(given, hides) : 'mutable';
  }
  if (name === 'Record') return insideAll(given.slice(1), hides);
  if (name === READONLY_WRAPPER || READONLY_CONTAINERS.includes(name ?? '')) {
    return referenceProtection(type, hides);
  }
  return 'shallow';
}

function wrappedProtection(type: ESTree.TSType, hides: Hides): Protection {
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    return combined(type.types.map((one) => wrappedProtection(one, hides)));
  }
  if (type.type === 'TSArrayType') return insideAll([type.elementType], hides);
  if (type.type === 'TSTupleType') return insideAll(type.elementTypes.map(elementOf), hides);
  if (type.type === 'TSTypeReference') return wrappedReference(type, hides);
  if (type.type === 'TSTypeLiteral' && type.members.length > 0) {
    return membersProtection(type.members, hides);
  }
  return typeProtection(type, hides);
}

function referenceProtection(type: ESTree.TSTypeReference, hides: Hides): Protection {
  const name = builtInName(type, hides);
  if (name === undefined) return 'unseen';
  if (MUTABLE_CONTAINERS.includes(name)) return 'mutable';
  const given = argumentsOf(type);
  const [first] = given;
  if (first === undefined) return 'unseen';
  if (name === READONLY_WRAPPER) return wrappedProtection(first, hides);
  return READONLY_CONTAINERS.includes(name) ? insideAll(given, hides) : 'unseen';
}

export function typeProtection(type: ESTree.TSType, hides: Hides): Protection {
  if (type.type === 'TSTypeReference') return referenceProtection(type, hides);
  if (type.type === 'TSTypeOperator') {
    return type.operator === 'readonly' ? wrappedProtection(type.typeAnnotation, hides) : 'unseen';
  }
  if (type.type === 'TSArrayType' || type.type === 'TSTupleType') return 'mutable';
  if (type.type === 'TSTypeLiteral') return literalProtection(type, hides);
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    return combined(type.types.map((one) => typeProtection(one, hides)));
  }
  return DEEP_TYPES.includes(type.type) ? 'deep' : 'unseen';
}

function isNamedMember(member: ESTree.TSSignature, key: PartKey): boolean {
  if (member.type !== 'TSPropertySignature' || member.computed) return false;
  if (member.key.type === 'Identifier') return member.key.name === key;
  return member.key.type === 'Literal' && member.key.value === key;
}

function memberPartTypes(type: ESTree.TSTypeLiteral, key: PartKey): readonly ESTree.TSType[] {
  const named = type.members.filter((member) => isNamedMember(member, key));
  const found =
    named.length > 0 ? named : type.members.filter((one) => one.type === 'TSIndexSignature');
  return found.flatMap(memberTypesOf);
}

function referencePartTypes(type: ESTree.TSTypeReference, key: PartKey): readonly ESTree.TSType[] {
  const name = type.typeName.type === 'Identifier' ? type.typeName.name : undefined;
  const [first, second] = argumentsOf(type);
  if (name === READONLY_WRAPPER) return first === undefined ? [] : partTypesOf(first, key);
  if (name === 'Record') return second === undefined ? [] : [second];
  const listed = name === 'Array' || name === 'ReadonlyArray';
  return listed && first !== undefined ? [first] : [];
}

export function partTypesOf(type: ESTree.TSType, key: PartKey): readonly ESTree.TSType[] {
  if (type.type === 'TSTypeOperator') return partTypesOf(type.typeAnnotation, key);
  if (type.type === 'TSArrayType') return [type.elementType];
  if (type.type === 'TSTupleType') {
    const element = typeof key === 'number' ? type.elementTypes[key] : undefined;
    return element === undefined ? [] : [elementOf(element)];
  }
  if (type.type === 'TSTypeLiteral') return memberPartTypes(type, key);
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    return type.types.flatMap((one) => partTypesOf(one, key));
  }
  return type.type === 'TSTypeReference' ? referencePartTypes(type, key) : [];
}

function partsUnderReadonly(type: ESTree.TSType): readonly ESTree.TSType[] {
  if (type.type === 'TSArrayType') return [type.elementType];
  if (type.type === 'TSTupleType') return type.elementTypes.map(elementOf);
  return [type];
}

function heldTypes(type: ESTree.TSType): readonly ESTree.TSType[] {
  if (type.type === 'TSTypeOperator') return partsUnderReadonly(type.typeAnnotation);
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') return type.types;
  if (type.type === 'TSTypeLiteral') return type.members.flatMap(memberTypesOf);
  if (type.type !== 'TSTypeReference') return [];
  const readonly = type.typeName.type === 'Identifier' && type.typeName.name === READONLY_WRAPPER;
  return readonly ? argumentsOf(type).flatMap(partsUnderReadonly) : argumentsOf(type);
}

export function holdsMutableList(type: ESTree.TSType): boolean {
  if (type.type === 'TSArrayType' || type.type === 'TSTupleType') return true;
  if (
    type.type === 'TSTypeReference' &&
    type.typeName.type === 'Identifier' &&
    type.typeName.name === 'Array'
  ) {
    return true;
  }
  return heldTypes(type).some(holdsMutableList);
}
