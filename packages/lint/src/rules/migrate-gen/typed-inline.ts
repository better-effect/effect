import { readTypeScript } from '../../airlocks/typescript-api.ts';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { TypedServices } from '../../kit/typed.ts';
import type { ResolvedRef, SpecRef } from './spec.ts';

function printable(text: string): boolean {
  return !text.includes('import(') && !/\bany\b/.test(text);
}

function typeArgumentsOf(services: TypedServices, operand: NodeRecord): readonly unknown[] {
  const type = services.checker.getTypeAtLocation(services.toTsNode(asNode(operand)));
  const alias: unknown = type.aliasTypeArguments;
  if (Array.isArray(alias)) return alias as readonly unknown[];
  if (isRecord(type) && 'target' in type) {
    return services.checker.getTypeArguments(
      type as unknown as Parameters<typeof services.checker.getTypeArguments>[0],
    );
  }
  return [];
}

function printedRef(services: TypedServices, operand: NodeRecord): ResolvedRef | undefined {
  const args = typeArgumentsOf(services, operand);
  const print = (index: number): string | undefined => {
    const arg = args[index];
    if (arg === undefined) return undefined;
    const text = services.checker.typeToString(
      arg as Parameters<typeof services.checker.typeToString>[0],
    );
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
  return readTypeScript(() => printedRef(services, operand));
}
