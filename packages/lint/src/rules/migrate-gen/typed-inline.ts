import { settleSync } from '@better-effect/kernel';
import type { Type, TypeReference } from 'typescript';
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
