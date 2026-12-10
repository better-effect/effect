import type { Node as TsNode, Type, TypeChecker } from 'typescript';

const LEGACY_TAG_KEY = '_tag';

function hasLiteralTag(checker: TypeChecker, type: Type, at: TsNode): boolean {
  const symbol = checker.getPropertyOfType(type, LEGACY_TAG_KEY);
  return symbol !== undefined && checker.getTypeOfSymbolAtLocation(symbol, at).isStringLiteral();
}

function looksLikeError(checker: TypeChecker, type: Type, at: TsNode): boolean {
  return ['message', 'name'].every((key) => {
    const symbol = checker.getPropertyOfType(type, key);
    if (symbol === undefined) return false;
    const propertyType = checker.getTypeOfSymbolAtLocation(symbol, at);
    return propertyType.isStringLiteral() || checker.typeToString(propertyType) === 'string';
  });
}

export function isTaggedDataUnion(checker: TypeChecker, type: Type, at: TsNode): boolean {
  if (!type.isUnion() || type.types.length < 2) return false;
  return type.types.every(
    (member) => hasLiteralTag(checker, member, at) && !looksLikeError(checker, member, at),
  );
}
