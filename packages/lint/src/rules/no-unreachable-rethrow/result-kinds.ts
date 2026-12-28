import type { Type, TypeChecker } from 'typescript';
import { asNode } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isTypeParameterType } from '../../kit/type-flags.ts';
import type { TypedServices } from '../../kit/typed.ts';

export type ResultKind = 'ok' | 'failure' | 'defect' | 'aborted';

export interface ResultMember {
  readonly kind: ResultKind;
  readonly type: Type;
}

const KIND_ORDER: readonly ResultKind[] = Object.freeze(['ok', 'failure', 'defect', 'aborted']);

const CAUSE_OF = 'causeOf';

function memberKindOf(checker: TypeChecker, member: Type): ResultKind | undefined {
  const symbol = isTypeParameterType(member) ? undefined : member.getProperty('kind');
  if (symbol === undefined) return undefined;
  const type = checker.getTypeOfSymbol(symbol);
  if (!type.isStringLiteral()) return undefined;
  return KIND_ORDER.find((kind) => kind === type.value);
}

export function resultMembersOf(checker: TypeChecker, type: Type): readonly ResultMember[] {
  const members = type.isUnion() ? type.types : [type];
  const found = members.flatMap((member) => {
    const kind = memberKindOf(checker, member);
    return kind === undefined ? [] : [{ kind, type: member }];
  });
  return found.length === members.length ? found : [];
}

export function kindsOf(members: readonly ResultMember[]): readonly ResultKind[] {
  return KIND_ORDER.filter((kind) => members.some((member) => member.kind === kind));
}

function causeParameterOf(services: TypedServices, source: NodeRecord): Type | undefined {
  const { checker } = services;
  const module = checker.getSymbolAtLocation(services.toTsNode(asNode(source)));
  const exported = module === undefined ? [] : checker.getExportsOfModule(module);
  const [parameter] = exported
    .filter((symbol) => symbol.getName() === CAUSE_OF)
    .flatMap((symbol) => checker.getTypeOfSymbol(symbol).getCallSignatures())
    .flatMap((signature) => signature.getParameters());
  return parameter === undefined ? undefined : checker.getTypeOfSymbol(parameter);
}

export function isAcceptedByCauseOf(
  services: TypedServices,
  source: NodeRecord,
  members: readonly ResultMember[],
): boolean {
  const parameter = causeParameterOf(services, source);
  if (parameter === undefined) return false;
  return members.every(({ type }) => services.checker.isTypeAssignableTo(type, parameter));
}
