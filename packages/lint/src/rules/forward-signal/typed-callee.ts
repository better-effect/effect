import type { Node } from '@oxlint/plugins';
import type { CallLikeExpression, Node as TsNode, Type } from 'typescript';
import { isRecord } from '../../kit/ast.ts';
import type { TypedServices } from '../../kit/typed.ts';
import type { SignalTarget } from './matching.ts';

const KEYS: readonly ('signal' | 'abortSignal')[] = Object.freeze(['signal', 'abortSignal']);

export const SYNC_PLATFORM_CALLS: readonly string[] = Object.freeze([
  'execFileSync',
  'execSync',
  'spawnSync',
]);

export const SYNC_PLATFORM_MODULES: readonly string[] = Object.freeze(['child_process']);

const isCallLike = (node: TsNode): node is CallLikeExpression => 'arguments' in node;

const textOfName = (node: unknown): string | undefined => {
  const name = isRecord(node) ? node['name'] : undefined;
  const text = isRecord(name) ? name['text'] : undefined;
  return typeof text === 'string' ? text : undefined;
};

const isPlatformSync = (declaration: unknown): boolean => {
  const name = textOfName(declaration);
  const block = isRecord(declaration) ? declaration['parent'] : undefined;
  const moduleDecl = isRecord(block) ? block['parent'] : undefined;
  const moduleName = textOfName(moduleDecl);
  return (
    name !== undefined &&
    moduleName !== undefined &&
    SYNC_PLATFORM_CALLS.includes(name) &&
    SYNC_PLATFORM_MODULES.includes(moduleName)
  );
};

const acceptsAbortSignal = (type: Type): boolean => {
  const parts = type.isUnion() ? type.types : [type];
  return parts.some((part) => part.getSymbol()?.getName() === 'AbortSignal');
};

export function typedTarget(
  services: TypedServices,
  call: Node,
  name: string,
): SignalTarget | undefined {
  const { checker } = services;
  const tsCall = services.toTsNode(call);
  if (!isCallLike(tsCall)) return undefined;
  const signature = checker.getResolvedSignature(tsCall);
  if (signature === undefined) return undefined;
  if (isPlatformSync(signature.getDeclaration())) return undefined;
  const parameters = signature.getParameters();
  const last = parameters[parameters.length - 1];
  if (last === undefined) return undefined;
  const options = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(last, tsCall));
  for (const key of KEYS) {
    const property = options.getProperty(key);
    if (property === undefined) continue;
    if (acceptsAbortSignal(checker.getTypeOfSymbolAtLocation(property, tsCall))) {
      return { name, option: key, argIndex: parameters.length - 1 };
    }
  }
  return undefined;
}
