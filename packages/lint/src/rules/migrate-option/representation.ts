import type { Symbol as TsSymbol, Type, TypeChecker } from 'typescript';
import { isUnknownType, sharesFlags, typeArgumentsOf } from '../../kit/type-flags.ts';

export type Representation = 'plain' | 'union' | 'undecided';

const OPTION_CONSTITUENTS: ReadonlySet<string> = new Set(['Some', 'None']);
const KIND_TAGS: ReadonlySet<string> = new Set(['some', 'none']);

function declaredByEffect(checker: TypeChecker, symbol: TsSymbol): boolean {
  return checker.getFullyQualifiedName(symbol).includes('effect');
}

function isOptionConstituent(checker: TypeChecker, part: Type): boolean {
  const symbol = part.getSymbol();
  return (
    symbol !== undefined &&
    OPTION_CONSTITUENTS.has(symbol.getName()) &&
    declaredByEffect(checker, symbol)
  );
}

export function isEffectOption(checker: TypeChecker, type: Type): boolean {
  return (
    type.isUnion() &&
    type.types.length > 0 &&
    type.types.every((part) => isOptionConstituent(checker, part))
  );
}

function hasKindTag(checker: TypeChecker, part: Type): boolean {
  const kind = part.getProperty('kind');
  if (kind === undefined) return false;
  const tag = checker.getTypeOfSymbol(kind);
  return tag.isStringLiteral() && KIND_TAGS.has(tag.value);
}

export function isKindUnion(checker: TypeChecker, type: Type): boolean {
  return (
    type.isUnion() && type.types.length > 0 && type.types.every((part) => hasKindTag(checker, part))
  );
}

export function isOptionLike(checker: TypeChecker, type: Type): boolean {
  return isEffectOption(checker, type) || isKindUnion(checker, type);
}

export function optionArguments(checker: TypeChecker, type: Type): readonly Type[] {
  return type.isUnion() ? type.types.flatMap((part) => typeArgumentsOf(checker, part)) : [];
}

function isAnyOrVoid(checker: TypeChecker, type: Type): boolean {
  return (
    sharesFlags(type, checker.getAnyType()) ||
    sharesFlags(type, checker.getVoidType()) ||
    isUnknownType(checker, type)
  );
}

function excludesTypeParameter(
  checker: TypeChecker,
  type: Type,
  nullish: Type,
  strict: boolean,
): boolean {
  const constraint = checker.getBaseConstraintOfType(type);
  return (
    constraint !== undefined &&
    constraint !== type &&
    !isUnknownType(checker, constraint) &&
    excludesMember(checker, constraint, nullish, strict)
  );
}

export function excludesMember(
  checker: TypeChecker,
  type: Type,
  nullish: Type,
  strict: boolean,
): boolean {
  if (!strict) return true;
  if (isEffectOption(checker, type) || isAnyOrVoid(checker, type)) return false;
  if (sharesFlags(type, nullish)) return false;
  if (type.isUnion()) {
    return type.types.every((part) => excludesMember(checker, part, nullish, strict));
  }
  if (type.isIntersection()) {
    return type.types.some((part) => excludesMember(checker, part, nullish, strict));
  }
  return type.isTypeParameter() ? excludesTypeParameter(checker, type, nullish, strict) : true;
}

function plainValues(checker: TypeChecker, type: Type): readonly Type[] {
  return optionArguments(checker, type).filter((arg) => !sharesFlags(arg, checker.getNeverType()));
}

function unionWithUndefined(checker: TypeChecker, type: Type): boolean {
  const undefinedType = checker.getUndefinedType();
  return (
    type.isUnion() &&
    !isAnyOrVoid(checker, type) &&
    type.types.some((part) => sharesFlags(part, undefinedType))
  );
}

export function representationOf(
  checker: TypeChecker,
  type: Type,
  strict: boolean,
): Representation {
  if (isEffectOption(checker, type)) {
    const undefinedType = checker.getUndefinedType();
    const values = plainValues(checker, type);
    if (values.length === 0) return 'undecided';
    return values.every((arg) => excludesMember(checker, arg, undefinedType, strict))
      ? 'plain'
      : 'union';
  }
  if (isKindUnion(checker, type)) return 'union';
  return unionWithUndefined(checker, type) ? 'plain' : 'undecided';
}

export function optionValueCanBeNull(checker: TypeChecker, type: Type, strict: boolean): boolean {
  const nullType = checker.getNullType();
  return optionArguments(checker, type).some(
    (arg) => !excludesMember(checker, arg, nullType, strict),
  );
}
