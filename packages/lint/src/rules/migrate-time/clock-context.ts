import type { SourceCode } from '@oxlint/plugins';
import { asNode, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

export type Bindings = ReadonlyMap<string, EffectBinding>;

export interface ClockContext {
  readonly bindings: Bindings;
  readonly sourceCode: SourceCode;
  readonly filename: string;

  readonly clockName: string | undefined;
}

export function textOf(context: ClockContext, node: NodeRecord): string {
  return context.sourceCode.getText(asNode(node));
}

export function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return Array.isArray(call['arguments']) ? nodesOf(call['arguments']) : [];
}
