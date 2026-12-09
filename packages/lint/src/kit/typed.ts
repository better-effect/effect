import { panic, settleSync } from '@better-effect/kernel';
import type { Context, Node } from '@oxlint/plugins';
import type { Node as TsNode, Program as TsProgram, TypeChecker } from 'typescript';
import { isRecord } from './ast.ts';

export interface TypedServices {
  readonly program: TsProgram;
  readonly checker: TypeChecker;
  toTsNode: (node: Node) => TsNode;
}

interface NodeMap {
  get: (node: Node) => TsNode | undefined;
}

function isNodeMap(value: unknown): value is NodeMap {
  return isRecord(value) && typeof value['get'] === 'function';
}

function isProgram(value: unknown): value is TsProgram {
  return isRecord(value) && typeof value['getTypeChecker'] === 'function';
}

function typedServicesOf(context: Context): TypedServices | undefined {
  const sourceCode: unknown = context.sourceCode;
  const services: unknown = isRecord(sourceCode) ? sourceCode['parserServices'] : undefined;
  if (!isRecord(services)) return undefined;
  const program = services['program'];
  if (!isProgram(program)) return undefined;
  const map = services['esTreeNodeToTSNodeMap'];
  return {
    program,
    checker: program.getTypeChecker(),
    toTsNode(node) {
      const mapped = isNodeMap(map) ? map.get(node) : undefined;
      return mapped ?? panic(new RangeError('no TypeScript node for this node'));
    },
  };
}

export function getTypedServices(context: Context): TypedServices | undefined {
  const settled = settleSync(() => typedServicesOf(context));
  return settled.kind === 'ok' ? settled.value : undefined;
}
