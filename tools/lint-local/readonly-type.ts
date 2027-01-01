import type { ESTree } from '@oxlint/plugins';

type TypeNode = ESTree.TSTypeAnnotation['typeAnnotation'];

type TypeReference = Extract<TypeNode, { readonly type: 'TSTypeReference' }>;

type Member = Extract<TypeNode, { readonly type: 'TSTypeLiteral' }>['members'][number];

type TupleElement = Extract<TypeNode, { readonly type: 'TSTupleType' }>['elementTypes'][number];

export type TypeName = Extract<TypeReference['typeName'], { readonly type: 'Identifier' }>;

export type Hides = (name: TypeName) => boolean;

export type Protection = 'deep' | 'shallow' | 'unseen' | 'mutable';

const WEAKEST_FIRST: readonly Protection[] = Object.freeze([
  'mutable',
  'unseen',
  'shallow',
  'deep',
]);

const VALUE_TYPES: readonly string[] = Object.freeze([
  'TSBigIntKeyword',
  'TSBooleanKeyword',
  'TSFunctionType',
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

const MUTABLE_CONTAINERS: readonly string[] = Object.freeze([
  'Array',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
]);

const READONLY_CONTAINERS: readonly string[] = Object.freeze([
  'ReadonlyArray',
  'ReadonlyMap',
  'ReadonlySet',
]);

const READONLY_WRAPPER = 'Readonly';

function weakest(all: readonly Protection[]): Protection {
  return WEAKEST_FIRST.find((protection) => all.includes(protection)) ?? 'unseen';
}

function containerOf(parts: readonly Protection[]): Protection {
  if (parts.includes('mutable')) return 'mutable';
  return parts.every((part) => part === 'deep') ? 'deep' : 'shallow';
}

function elementProtection(element: TupleElement, hides: Hides): Protection {
  if (element.type === 'TSNamedTupleMember') return elementProtection(element.elementType, hides);
  if (element.type === 'TSOptionalType') return typeProtection(element.typeAnnotation, hides);
  if (element.type !== 'TSRestType') return typeProtection(element, hides);
  return restProtection(element.typeAnnotation, hides);
}

function restProtection(spread: TupleElement, hides: Hides): Protection {
  if (spread.type === 'TSNamedTupleMember') return restProtection(spread.elementType, hides);
  if (spread.type === 'TSOptionalType' || spread.type === 'TSRestType') {
    return elementProtection(spread, hides);
  }
  const parts =
    spread.type === 'TSTypeReference' ? arrayParts(spread, hides) : listParts(spread, hides);
  return parts === undefined ? typeProtection(spread, hides) : containerOf(parts);
}

function arrayParts(type: TypeReference, hides: Hides): readonly Protection[] | undefined {
  const { typeName } = type;
  if (typeName.type !== 'Identifier' || typeName.name !== 'Array' || hides(typeName)) {
    return undefined;
  }
  return (type.typeArguments?.params ?? []).map((part) => typeProtection(part, hides));
}

function listParts(type: TypeNode, hides: Hides): readonly Protection[] | undefined {
  if (type.type === 'TSArrayType') return [typeProtection(type.elementType, hides)];
  if (type.type !== 'TSTupleType') return undefined;
  return type.elementTypes.map((element) => elementProtection(element, hides));
}

type Method = Extract<Member, { readonly type: 'TSMethodSignature' }>;

function setterType(method: Method): Method['returnType'] | undefined {
  const [taken] = method.params;
  return taken !== undefined && 'typeAnnotation' in taken ? taken.typeAnnotation : undefined;
}

function methodProtection(method: Method, forced: boolean, hides: Hides): Protection {
  if (!forced) return 'mutable';
  if (method.kind === 'method') return 'deep';
  const annotation = method.kind === 'get' ? method.returnType : setterType(method);
  const judged = annotation?.typeAnnotation;
  return judged === undefined ? 'unseen' : typeProtection(judged, hides);
}

function memberProtection(member: Member, forced: boolean, hides: Hides): Protection {
  if (member.type === 'TSMethodSignature') return methodProtection(member, forced, hides);
  if (member.type !== 'TSPropertySignature' && member.type !== 'TSIndexSignature') return 'unseen';
  if (!forced && !member.readonly) return 'mutable';
  const annotated = member.typeAnnotation?.typeAnnotation;
  return annotated === undefined ? 'unseen' : typeProtection(annotated, hides);
}

function literalProtection(members: readonly Member[], forced: boolean, hides: Hides): Protection {
  if (members.length === 0) return 'unseen';
  return containerOf(members.map((member) => memberProtection(member, forced, hides)));
}

function referenceProtection(type: TypeReference, hides: Hides): Protection {
  const { typeName } = type;
  if (typeName.type !== 'Identifier' || hides(typeName)) return 'unseen';
  if (MUTABLE_CONTAINERS.includes(typeName.name)) return 'mutable';
  const parts = type.typeArguments?.params ?? [];
  const [first] = parts;
  if (first === undefined) return 'unseen';
  if (typeName.name === READONLY_WRAPPER) return readonlyProtection(first, hides);
  if (!READONLY_CONTAINERS.includes(typeName.name)) return 'unseen';
  return containerOf(parts.map((part) => typeProtection(part, hides)));
}

function recordProtection(parts: readonly TypeNode[], hides: Hides): Protection {
  const [, value] = parts;
  return value === undefined ? 'shallow' : containerOf([typeProtection(value, hides)]);
}

function wrappedReference(type: TypeReference, hides: Hides): Protection {
  const { typeName } = type;
  if (typeName.type !== 'Identifier' || hides(typeName)) return 'shallow';
  const array = arrayParts(type, hides);
  if (array !== undefined) return containerOf(array);
  const parts = type.typeArguments?.params ?? [];
  if (MUTABLE_CONTAINERS.includes(typeName.name)) return 'mutable';
  if (typeName.name === 'Record') return recordProtection(parts, hides);
  const known = typeName.name === READONLY_WRAPPER || READONLY_CONTAINERS.includes(typeName.name);
  return known ? typeProtection(type, hides) : 'shallow';
}

function readonlyProtection(type: TypeNode, hides: Hides): Protection {
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    return weakest(type.types.map((part) => readonlyProtection(part, hides)));
  }
  if (type.type === 'TSTypeLiteral') return literalProtection(type.members, true, hides);
  if (type.type === 'TSTypeReference') return wrappedReference(type, hides);
  const parts = listParts(type, hides);
  return parts === undefined ? typeProtection(type, hides) : containerOf(parts);
}

function operatorProtection(
  type: Extract<TypeNode, { readonly type: 'TSTypeOperator' }>,
  hides: Hides,
): Protection {
  const parts = type.operator === 'readonly' ? listParts(type.typeAnnotation, hides) : undefined;
  return parts === undefined ? 'unseen' : containerOf(parts);
}

export function typeProtection(type: TypeNode, hides: Hides): Protection {
  if (VALUE_TYPES.includes(type.type)) return 'deep';
  if (type.type === 'TSArrayType' || type.type === 'TSTupleType') return 'mutable';
  if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
    return weakest(type.types.map((part) => typeProtection(part, hides)));
  }
  if (type.type === 'TSTypeOperator') return operatorProtection(type, hides);
  if (type.type === 'TSTypeLiteral') return literalProtection(type.members, false, hides);
  return type.type === 'TSTypeReference' ? referenceProtection(type, hides) : 'unseen';
}
