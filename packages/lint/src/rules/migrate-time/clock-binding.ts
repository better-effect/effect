import type { SourceCode, Variable } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calledDeclarator, effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import { hidesValueAt, isEmittedCallee } from '../../kit/emitted-names.ts';
import { scopeAt } from '../../kit/node-guards.ts';
import type { Bindings } from './clock-context.ts';

export function valueAt(
  sourceCode: SourceCode,
  at: NodeRecord,
  name: string,
): Variable | undefined {
  for (let scope = scopeAt(sourceCode, at); scope !== null; scope = scope.upper) {
    const variable = scope.set.get(name);
    if (variable !== undefined && hidesValueAt(scope, variable, at)) return variable;
  }
  return undefined;
}

export function isClockVariable(
  variable: Variable,
  sourceCode: SourceCode,
  bindings: Bindings,
): boolean {
  return variable.defs.some((definition) => {
    const node: unknown = definition.node;
    const bound = isRecord(node) ? calledDeclarator(node) : undefined;
    if (bound?.name !== variable.name) return false;
    return (
      isEmittedCallee(sourceCode, bound.callee, 'fakeClock') ||
      isMember(effectMemberOf(bound.callee, bindings), 'TestClock', 'layer')
    );
  });
}
