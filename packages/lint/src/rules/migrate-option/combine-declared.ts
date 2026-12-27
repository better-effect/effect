import type { Node as TsNode, Signature, Symbol as TsSymbol, Type, TypeChecker } from 'typescript';
import {
  asNode,
  asRecord,
  descendantNodes,
  identifierName,
  isRecord,
  nameOrValueOf,
  parentOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import { isUnknownType, typeArgumentsOf } from '../../kit/type-flags.ts';
import { isCallNode, representationOfExpected } from './bridges.ts';
import {
  checkerOf,
  declaredByEffect,
  hasKindTag,
  isEffectOption,
  isOptionConstituent,
  isOptionLike,
  isOptionTypeReference,
  representationOf,
  typeOfNode,
  variableAtName,
} from './representation.ts';
import type { Representation, Scan } from './representation.ts';

type Source = (scan: Scan, node: NodeRecord) => Type | undefined;

const CARRIERS: ReadonlySet<string> = new Set(['Effect', 'Promise']);
const INDIRECT_TYPES: ReadonlySet<string> = new Set(['TSIndexedAccessType', 'TSTypeQuery']);

function isOptionAlias(checker: TypeChecker, alias: TsSymbol | undefined): boolean {
  return alias?.getName() === 'Option' && declaredByEffect(checker, alias);
}

export function unaliased(scan: Scan, type: Type): Type {
  const checker = checkerOf(scan);
  const alias = type.aliasSymbol;
  if (checker === undefined || alias === undefined) return type;
  return isOptionAlias(checker, alias) ? type : checker.getDeclaredTypeOfSymbol(alias);
}

export function formOf(scan: Scan, type: Type | undefined): Representation | undefined {
  return type === undefined ? undefined : representationOfExpected(scan, type);
}

export function declaredFormOf(scan: Scan, type: Type | undefined): Representation | undefined {
  return type === undefined ? undefined : formOf(scan, unaliased(scan, type));
}

export function clearFormOf(scan: Scan, type: Type | undefined): Representation {
  const checker = checkerOf(scan);
  if (checker === undefined || type === undefined) return 'undecided';
  const holdsOption = (type.isUnion() ? type.types : [type]).some(
    (part) => isOptionConstituent(checker, part) || hasKindTag(checker, part),
  );
  const isMixed = holdsOption && !isOptionLike(checker, type);
  return isMixed ? 'undecided' : representationOf(checker, type, scan.strict);
}

export function openParameterOf(scan: Scan, type: Type): Type | undefined {
  const checker = checkerOf(scan);
  if (checker === undefined || formOf(scan, type) !== undefined) return undefined;
  return (type.isUnion() ? type.types : [type]).find((part) => {
    const constraint = part.isTypeParameter() ? checker.getBaseConstraintOfType(part) : part;
    return constraint === undefined || (constraint !== part && isUnknownType(checker, constraint));
  });
}

export function timesWritten(parameter: Type, nodes: readonly TsNode[]): number {
  const name = parameter.getSymbol()?.getName();
  const words = nodes.flatMap((node) => node.getText().split(/[^$\p{ID_Continue}]+/u));
  return words.filter((word) => word === name).length;
}

export function signatureOf(scan: Scan, call: NodeRecord): Signature | undefined {
  const node = scan.typed?.toTsNode(asNode(call));
  if (node === undefined || !isCallNode(node)) return undefined;
  return checkerOf(scan)?.getResolvedSignature(node);
}

export function returnTypeOf(scan: Scan, call: NodeRecord): Type | undefined {
  const checker = checkerOf(scan);
  const declaration = signatureOf(scan, call)?.declaration;
  if (checker === undefined || declaration === undefined) return undefined;
  if (declaration.type !== undefined) return checker.getTypeAtLocation(declaration.type);
  const [signature, ...others] = checker.getTypeAtLocation(declaration).getCallSignatures();
  return others.length > 0 ? undefined : signature?.getReturnType();
}

function writtenTypeOf(scan: Scan, symbol: TsSymbol | undefined): Type | undefined {
  const declaration = symbol?.valueDeclaration;
  if (declaration === undefined || !('type' in declaration)) return undefined;
  return declaration.type === undefined
    ? undefined
    : checkerOf(scan)?.getTypeAtLocation(declaration);
}

export function memberType(scan: Scan, owner: Type | undefined, key: NodeRecord): Type | undefined {
  const checker = checkerOf(scan);
  if (checker === undefined || owner === undefined) return undefined;
  if (openParameterOf(scan, owner) !== undefined) return owner;
  const name = key['computed'] === true ? undefined : nameOrValueOf(key['key'] ?? key['property']);
  return name === undefined
    ? undefined
    : writtenTypeOf(scan, checker.getNonNullableType(owner).getProperty(name));
}

export function annotationType(scan: Scan, written: unknown): Type | undefined {
  const checker = checkerOf(scan);
  if (checker === undefined || !isRecord(written)) return undefined;
  if (written['type'] === 'TSTypeAnnotation')
    return annotationType(scan, written['typeAnnotation']);
  const type = typeOfNode(scan, written);
  if (isOptionTypeReference(scan, written)) return type;
  const isIndirect = [written, ...descendantNodes(written)].some((node) =>
    INDIRECT_TYPES.has(String(node['type'])),
  );
  return isIndirect || isOptionAlias(checker, type?.aliasSymbol) ? undefined : type;
}

function callType(scan: Scan, call: NodeRecord): Type | undefined {
  const declared = returnTypeOf(scan, call);
  const callee = call['callee'];
  const isEffectCall =
    isRecord(callee) && resolveEffectMember(asNode(callee), scan.bindings) !== undefined;
  if (!isEffectCall) return declared;
  return formOf(scan, declared) === undefined ? undefined : typeOfNode(scan, call);
}

function carriedType(scan: Scan, node: NodeRecord): Type | undefined {
  const checker = checkerOf(scan);
  const argument = node['argument'];
  if (checker === undefined || !isRecord(argument) || !isUnwrapping(node)) return undefined;
  const source = valueType(scan, argument);
  const type = source === undefined ? undefined : unaliased(scan, source);
  if (type === undefined || !CARRIERS.has(type.getSymbol()?.getName() ?? '')) return undefined;
  return typeArgumentsOf(checker, type)[0];
}

const SOURCES: ReadonlyMap<string, Source> = new Map<string, Source>([
  ['Identifier', nameType],
  ['CallExpression', callType],
  ['AwaitExpression', carriedType],
  ['YieldExpression', carriedType],
  ['TSAsExpression', (scan, cast) => annotationType(scan, cast['typeAnnotation'])],
  [
    'MemberExpression',
    (scan, member) => {
      const object = member['object'];
      return isRecord(object) ? memberType(scan, typeOfNode(scan, object), member) : undefined;
    },
  ],
]);

function valueType(scan: Scan, value: NodeRecord): Type | undefined {
  return SOURCES.get(String(value['type']))?.(scan, value);
}

function bindingType(scan: Scan, name: NodeRecord): Type | undefined {
  if (isRecord(name['typeAnnotation'])) return annotationType(scan, name['typeAnnotation']);
  const parent = parentOf(name);
  if (parent === undefined) return undefined;
  const init = parent['init'];
  if (parent['type'] === 'VariableDeclarator') {
    return isRecord(init) ? valueType(scan, init) : undefined;
  }
  const pattern = parentOf(parent);
  return parent['type'] === 'Property' && pattern?.['type'] === 'ObjectPattern'
    ? memberType(scan, typeOfNode(scan, pattern), parent)
    : undefined;
}

export function isUnwrapping(node: NodeRecord): boolean {
  return node['type'] === 'AwaitExpression' || node['delegate'] === true;
}

export function nameType(scan: Scan, name: NodeRecord): Type | undefined {
  const [definition, ...others] =
    variableAtName(scan, name, identifierName(name) ?? '')?.defs ?? [];
  return definition === undefined || others.length > 0
    ? undefined
    : bindingType(scan, asRecord(definition.name));
}

export function isReadAsDeclared(scan: Scan, name: NodeRecord): boolean {
  const checker = checkerOf(scan);
  const type = typeOfNode(scan, name);
  if (checker === undefined || type === undefined || !isEffectOption(checker, type)) return true;
  return declaredFormOf(scan, nameType(scan, name)) === formOf(scan, type);
}
