import { settleSync } from '@better-effect/kernel';
import type { Type, TypeChecker, TypeReference } from 'typescript';
import { asNode } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { TypedServices } from '../../kit/typed.ts';
import type { ResolvedRef, SpecRef } from './spec.ts';

function printable(text: string): boolean {
  return !text.includes('import(') && !/\bany\b/.test(text);
}

function isTypeReference(type: Type): type is TypeReference {
  return 'target' in type;
}

function typeArgumentsOf(services: TypedServices, operand: NodeRecord): readonly Type[] {
  const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(operand)));
  const alias = type.aliasTypeArguments;
  if (alias !== undefined) return alias;
  if (isTypeReference(type)) return services.checker.getTypeArguments(type);
  return [];
}

function printedRef(services: TypedServices, operand: NodeRecord): ResolvedRef | undefined {
  const args = typeArgumentsOf(services, operand);
  const print = (index: number): string | undefined => {
    const arg = args[index];
    if (arg === undefined) return undefined;
    const text = services.checker.typeToString(arg);
    return text === 'never' ? undefined : text;
  };
  const error = print(1);
  const deps = print(2);
  if ((error !== undefined && !printable(error)) || (deps !== undefined && !printable(deps))) {
    return undefined;
  }
  return { error, deps };
}

export function printRef(services: TypedServices, ref: SpecRef): ResolvedRef | undefined {
  const operand = ref.operand;
  if (operand === undefined) return { error: ref.error, deps: ref.deps };
  const read = settleSync(() => printedRef(services, operand));
  return read.kind === 'ok' ? read.value : undefined;
}

const membersOf = (type: Type): readonly Type[] => (type.isUnion() ? type.types : [type]);

function failureTypes(checker: TypeChecker, type: Type): readonly Type[] {
  const [signature] = type.getCallSignatures();
  if (signature === undefined) {
    const error = isTypeReference(type) ? checker.getTypeArguments(type)[1] : undefined;
    return error === undefined ? [] : membersOf(error);
  }
  const result = checker.getAwaitedType(signature.getReturnType());
  return (result === undefined ? [] : membersOf(result)).flatMap((member) => {
    const error = member.getProperty('error');
    return error === undefined ? [] : membersOf(checker.getTypeOfSymbol(error));
  });
}

export function raisesOneErrorClass(services: TypedServices, operand: NodeRecord): boolean {
  const read = settleSync(() => {
    const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(operand)));
    const errors = new Set(failureTypes(services.checker, type));
    const [error] = errors;
    return errors.size === 1 && error?.getProperty('name') !== undefined;
  });
  return read.kind === 'ok' && read.value;
}
