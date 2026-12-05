/* eslint-disable @better-effect/no-generic-error -- the RED stubs of Q42 throw this form until #703 lands; GREEN replaces them */
import type { Symbol as TsSymbol, Type, TypeChecker } from 'typescript';

export type KnownTypeGetter = 'getAnyType' | 'getNeverType' | 'getNumberType';

export type TypeTest = (type: Type) => boolean;

export const typeTestOf: (
  checker: TypeChecker,
  getter: KnownTypeGetter,
) => TypeTest | undefined = () => {
  throw new Error('not implemented');
};

export const isUnknownType: (checker: TypeChecker, type: Type) => boolean = () => {
  throw new Error('not implemented');
};

export const isTypeParameterType: (type: Type) => boolean = () => {
  throw new Error('not implemented');
};

export const substitutionBaseOf: (type: Type) => Type | undefined = () => {
  throw new Error('not implemented');
};

export const typeArgumentsOf: (checker: TypeChecker, type: Type) => readonly Type[] = () => {
  throw new Error('not implemented');
};

export const aliasTargetOf: (
  checker: TypeChecker,
  symbol: TsSymbol,
) => TsSymbol | undefined = () => {
  throw new Error('not implemented');
};
