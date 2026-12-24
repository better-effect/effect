import ts from 'typescript';

const MAX_PLACEHOLDERS = 3;

const MAX_WITNESSES = 256;

const STRING_FILLS: readonly string[] = Object.freeze(['', 'x']);

const NUMBER_FILLS: readonly string[] = Object.freeze(['0', '1']);

const BIGINT_FILLS: readonly string[] = Object.freeze(['0']);

function isTemplate(type: ts.Type): type is ts.TemplateLiteralType {
  return (type.flags & ts.TypeFlags.TemplateLiteral) !== 0;
}

function partsOf(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

function borrowedFrom(other: ts.Type): readonly string[] {
  if (!isTemplate(other)) return [];
  const written = other.texts.filter((text) => text !== '');
  return [...new Set([other.texts.join(''), ...written])];
}

function fillsOf(placeholder: ts.Type, borrowed: readonly string[]): readonly string[] {
  if ((placeholder.flags & ts.TypeFlags.String) !== 0) return [...STRING_FILLS, ...borrowed];
  if ((placeholder.flags & ts.TypeFlags.Number) !== 0) return NUMBER_FILLS;
  if ((placeholder.flags & ts.TypeFlags.BigInt) !== 0) return BIGINT_FILLS;
  return [];
}

function candidatesOf(base: ts.TemplateLiteralType, other: ts.Type): readonly string[] {
  if (base.types.length > MAX_PLACEHOLDERS) return [];
  const borrowed = borrowedFrom(other);
  const [head = '', ...tails] = base.texts;
  let words: readonly string[] = [head];
  for (const [index, placeholder] of base.types.entries()) {
    const fills = fillsOf(placeholder, borrowed);
    words = words.flatMap((word) => fills.map((fill) => `${word}${fill}${tails[index] ?? ''}`));
  }
  return words.slice(0, MAX_WITNESSES);
}

function sharedKeys(checker: ts.TypeChecker, member: ts.Type, keyType: ts.Type): readonly string[] {
  const pairs = partsOf(member).flatMap((left) =>
    partsOf(keyType).map((right) => [left, right] as const),
  );
  const candidates = pairs.flatMap(([left, right]) => [
    ...(isTemplate(left) ? candidatesOf(left, right) : []),
    ...(isTemplate(right) ? candidatesOf(right, left) : []),
  ]);
  return [...new Set(candidates)].filter((candidate) => {
    const literal = checker.getStringLiteralType(candidate);
    return (
      checker.isTypeAssignableTo(literal, member) && checker.isTypeAssignableTo(literal, keyType)
    );
  });
}

export function reachesAlone(
  checker: ts.TypeChecker,
  object: ts.Type,
  info: ts.IndexInfo,
  member: ts.Type,
): boolean {
  if (!isTemplate(member)) return false;
  const others = checker
    .getIndexInfosOfType(object)
    .filter((other) => other !== info && (other.keyType.flags & ts.TypeFlags.String) === 0);
  return sharedKeys(checker, member, info.keyType).some((key) => {
    if (checker.getPropertyOfType(object, key) !== undefined) return false;
    const literal = checker.getStringLiteralType(key);
    return others.every((other) => !checker.isTypeAssignableTo(literal, other.keyType));
  });
}
