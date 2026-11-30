import type { Node as TsNode, Type, TypeChecker } from 'typescript';
import { FAILURE_TAG_KEYS } from '../../kit/failure-tag.ts';

/** True when the type has a string-literal property under one of the failure tag keys. */
function hasLiteralTag(checker: TypeChecker, type: Type, at: TsNode): boolean {
  return FAILURE_TAG_KEYS.some((key) => {
    const symbol = checker.getPropertyOfType(type, key);
    return symbol !== undefined && checker.getTypeOfSymbolAtLocation(symbol, at).isStringLiteral();
  });
}

/** True when the type has string `message` and `name` properties, as every error class has. */
function looksLikeError(checker: TypeChecker, type: Type, at: TsNode): boolean {
  return ['message', 'name'].every((key) => {
    const symbol = checker.getPropertyOfType(type, key);
    if (symbol === undefined) return false;
    const propertyType = checker.getTypeOfSymbolAtLocation(symbol, at);
    return propertyType.isStringLiteral() || checker.typeToString(propertyType) === 'string';
  });
}

/** True for a union of at least two object types that all carry a literal failure tag and none of which is an error. */
export function isTaggedDataUnion(checker: TypeChecker, type: Type, at: TsNode): boolean {
  if (!type.isUnion() || type.types.length < 2) return false;
  return type.types.every(
    (member) => hasLiteralTag(checker, member, at) && !looksLikeError(checker, member, at),
  );
}
