import type { Symbol as TsSymbol, Type, TypeChecker } from 'typescript';

declare function notImplemented(...unused: readonly unknown[]): never;

export type KnownTypeGetter = 'getAnyType' | 'getNeverType' | 'getNumberType';

export type TypeTest = (type: Type) => boolean;

export function typeTestOf(checker: TypeChecker, getter: KnownTypeGetter): TypeTest | undefined {
  return notImplemented(checker, getter);
}

export function isUnknownType(checker: TypeChecker, type: Type): boolean {
  return notImplemented(checker, type);
}

export function isTypeParameterType(type: Type): boolean {
  return notImplemented(type);
}

export function substitutionBaseOf(type: Type): Type | undefined {
  return notImplemented(type);
}

export function typeArgumentsOf(checker: TypeChecker, type: Type): readonly Type[] {
  return notImplemented(checker, type);
}

export function aliasTargetOf(checker: TypeChecker, symbol: TsSymbol): TsSymbol | undefined {
  return notImplemented(checker, symbol);
}
