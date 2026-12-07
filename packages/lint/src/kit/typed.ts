import type { Context, Node, SourceCode } from '@oxlint/plugins';
import type { Node as TsNode, Program as TsProgram, TypeChecker } from 'typescript';
import { isRecord } from './ast.ts';

/** Type information available to typed rules. */
export interface TypedServices {
  readonly program: TsProgram;
  readonly checker: TypeChecker;
  /** Maps an ESTree node to its TypeScript node. */
  toTsNode: (node: Node) => TsNode;
}

interface NodeMap {
  get: (node: Node) => TsNode | undefined;
}

function isNodeMap(value: unknown): value is NodeMap {
  return isRecord(value) && typeof value['get'] === 'function';
}

/** Type services of the current file, or undefined when the host has no program (never throws). */
export function getTypedServices(context: Context): TypedServices | undefined {
  try {
    const sourceCode = context.sourceCode as SourceCode | undefined;
    const services: unknown = sourceCode?.parserServices;
    if (!isRecord(services)) return undefined;
    const program = services['program'];
    if (!isRecord(program) || typeof program['getTypeChecker'] !== 'function') return undefined;
    const typedProgram = program as unknown as TsProgram;
    const map = services['esTreeNodeToTSNodeMap'];
    return {
      program: typedProgram,
      checker: typedProgram.getTypeChecker(),
      toTsNode(node) {
        const mapped = isNodeMap(map) ? map.get(node) : undefined;
        if (mapped === undefined) throw new Error('no TypeScript node for this node');
        return mapped;
      },
    };
  } catch {
    return undefined;
  }
}
