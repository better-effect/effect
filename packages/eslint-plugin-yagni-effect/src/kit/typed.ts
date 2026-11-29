import type { Context, Node } from '@oxlint/plugins';
import type { Node as TsNode, Program as TsProgram, TypeChecker } from 'typescript';
import { notImplemented } from './not-implemented.ts';

/** Type information available to typed rules. */
export interface TypedServices {
  readonly program: TsProgram;
  readonly checker: TypeChecker;
  /** Maps an ESTree node to its TypeScript node. */
  toTsNode(node: Node): TsNode;
}

/** Type services of the current file, or undefined when the host has no program (never throws). */
export function getTypedServices(context: Context): TypedServices | undefined {
  return notImplemented(context);
}
