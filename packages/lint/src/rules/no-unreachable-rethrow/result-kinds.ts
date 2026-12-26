import type { Type, TypeChecker } from 'typescript';
import { isTypeParameterType, typeTestOf } from '../../kit/type-flags.ts';

export type ResultKind = 'ok' | 'failure' | 'defect' | 'aborted';

const KIND_ORDER: readonly ResultKind[] = Object.freeze(['ok', 'failure', 'defect', 'aborted']);

const PAYLOAD_OF: Readonly<Record<ResultKind, string | undefined>> = Object.freeze({
  ok: undefined,
  failure: undefined,
  defect: 'defect',
  aborted: 'reason',
});

function literalKindOf(checker: TypeChecker, member: Type): ResultKind | undefined {
  const symbol = member.getProperty('kind');
  if (symbol === undefined) return undefined;
  const type = checker.getTypeOfSymbol(symbol);
  if (!type.isStringLiteral()) return undefined;
  return KIND_ORDER.find((kind) => kind === type.value);
}

function memberKindOf(checker: TypeChecker, member: Type): ResultKind | undefined {
  if (isTypeParameterType(member)) return undefined;
  const kind = literalKindOf(checker, member);
  if (kind === undefined) return undefined;
  const payload = PAYLOAD_OF[kind];
  return payload === undefined || member.getProperty(payload) !== undefined ? kind : undefined;
}

export function resultKindsOf(checker: TypeChecker, type: Type): readonly ResultKind[] | undefined {
  if (typeTestOf(checker, 'getNeverType')?.(type) === true) return [];
  if (isTypeParameterType(type)) return undefined;
  const members = type.isUnion() ? type.types : [type];
  const found = members.map((member) => memberKindOf(checker, member));
  if (found.includes(undefined)) return undefined;
  return KIND_ORDER.filter((kind) => found.includes(kind));
}
