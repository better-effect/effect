import { notImplemented } from '@better-effect/kernel';
import type { Symbol as TsSymbol, Type, TypeChecker } from 'typescript';

export type KnownTypeGetter = 'getAnyType' | 'getNeverType' | 'getNumberType';

export type TypeTest = (type: Type) => boolean;

export const typeTestOf: (checker: TypeChecker, getter: KnownTypeGetter) => TypeTest | undefined =
  notImplemented;

export const isUnknownType: (checker: TypeChecker, type: Type) => boolean = notImplemented;

export const isTypeParameterType: (type: Type) => boolean = notImplemented;

export const substitutionBaseOf: (type: Type) => Type | undefined = notImplemented;

export const typeArgumentsOf: (checker: TypeChecker, type: Type) => readonly Type[] =
  notImplemented;

export const aliasTargetOf: (checker: TypeChecker, symbol: TsSymbol) => TsSymbol | undefined =
  notImplemented;
