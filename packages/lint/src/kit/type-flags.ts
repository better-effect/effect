import type { Symbol as TsSymbol, Type, TypeChecker, TypeReference } from 'typescript';
import { isRecord } from './ast.ts';

export const UNKNOWN_TYPE_TEXT = 'unknown';

const UNRESOLVED_TYPE_NAME = 'error';

export type KnownTypeGetter = 'getAnyType' | 'getNeverType' | 'getNumberType';

export type TypeTest = (type: Type) => boolean;

function isTypeReference(type: Type): type is TypeReference {
  return 'target' in type && isRecord(type.target);
}

function isCompilerType(value: unknown): value is Type {
  return isRecord(value) && typeof value['flags'] === 'number';
}

export function typeTestOf(checker: TypeChecker, getter: KnownTypeGetter): TypeTest | undefined {
  if (typeof checker[getter] !== 'function') return undefined;
  const known = checker[getter]();
  if (typeof known.flags !== 'number') return undefined;
  const knownFlags = known.flags;
  return (type) => (type.flags & knownFlags) !== 0;
}

export function isUnknownType(checker: TypeChecker, type: Type): boolean {
  return type.getSymbol() === undefined && checker.typeToString(type) === UNKNOWN_TYPE_TEXT;
}

export function isUnresolvedType(type: Type): boolean {
  return 'intrinsicName' in type && type.intrinsicName === UNRESOLVED_TYPE_NAME;
}

export function isTypeParameterType(type: Type): boolean {
  return type.isTypeParameter();
}

export function substitutionBaseOf(type: Type): Type | undefined {
  if (!('baseType' in type)) return undefined;
  const base: unknown = type.baseType;
  return isCompilerType(base) ? base : undefined;
}

export function typeArgumentsOf(checker: TypeChecker, type: Type): readonly Type[] {
  return isTypeReference(type) && (checker.isTupleType(type) || type.target.isClassOrInterface())
    ? checker.getTypeArguments(type)
    : (type.aliasTypeArguments ?? []);
}

export function aliasTargetOf(checker: TypeChecker, symbol: TsSymbol): TsSymbol | undefined {
  return checker.getDeclaredTypeOfSymbol(symbol).getSymbol();
}
