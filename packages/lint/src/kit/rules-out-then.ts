import type { Node } from '@oxlint/plugins';
import type {
  Declaration,
  Node as TsNode,
  Symbol as TsSymbol,
  Type,
  TypeChecker,
  TypeNode,
} from 'typescript';
import type { TypedServices } from './typed.ts';

export const PRIMITIVE_TYPE_NAMES: readonly string[] = Object.freeze([
  'string',
  'number',
  'boolean',
  'bigint',
  'symbol',
  'null',
  'undefined',
  'void',
  'true',
  'false',
]);

export const NON_THEN_KEY_TYPE_NAMES: readonly string[] = Object.freeze(['number', 'symbol']);

function isNever(checker: TypeChecker, type: Type): boolean {
  return checker.typeToString(type) === 'never';
}

function hasWrittenValueType(
  declaration: Declaration,
): declaration is Declaration & { readonly type: TypeNode } {
  return !('parameters' in declaration) && 'type' in declaration && declaration.type !== undefined;
}

function isWrittenNever(checker: TypeChecker, property: TsSymbol): boolean {
  return (property.getDeclarations() ?? []).some(
    (declaration) =>
      hasWrittenValueType(declaration) &&
      isNever(checker, checker.getTypeFromTypeNode(declaration.type)),
  );
}

function thenIsNever(checker: TypeChecker, at: TsNode, then: TsSymbol): boolean {
  const printed = checker.typeToString(checker.getTypeOfSymbolAtLocation(then, at));
  if (printed === 'never') return true;
  return printed === 'undefined' && isWrittenNever(checker, then);
}

function cannotAddThen(checker: TypeChecker, at: TsNode, member: Type): boolean {
  const isParameter: boolean = member.isTypeParameter();
  if (isParameter || member.getSymbol() === undefined) return false;
  const then = member.getProperty('then');
  if (then !== undefined) return thenIsNever(checker, at, then);
  return checker
    .getIndexInfosOfType(member)
    .every((index) => NON_THEN_KEY_TYPE_NAMES.includes(checker.typeToString(index.keyType)));
}

function typeRulesOutThen(checker: TypeChecker, at: TsNode, type: Type): boolean {
  const rulesOut = (member: Type): boolean => typeRulesOutThen(checker, at, member);
  if (type.isUnion()) return type.types.every(rulesOut);
  if (type.isIntersection()) {
    return (
      type.types.some(rulesOut) &&
      type.types.every((member) => rulesOut(member) || cannotAddThen(checker, at, member))
    );
  }
  if (type.isLiteral() || PRIMITIVE_TYPE_NAMES.includes(checker.typeToString(type))) return true;
  const then = type.getProperty('then');
  return then !== undefined && thenIsNever(checker, at, then);
}

export function rulesOutThen(services: TypedServices, node: Node): boolean {
  const at = services.toTsNode(node);
  return typeRulesOutThen(services.checker, at, services.checker.getTypeAtLocation(at));
}
