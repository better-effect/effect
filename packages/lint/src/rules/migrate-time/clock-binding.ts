import type { SourceCode, Variable } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calledDeclarator, effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import { hidesValueAt, isEmittedCallee } from '../../kit/emitted-names.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import type { Bindings } from './clock-context.ts';

export function valueAt(
  sourceCode: SourceCode,
  at: NodeRecord,
  name: string,
): Variable | undefined {
  let variable = visibleVariable(scopeAt(sourceCode, at), name);
  while (variable !== undefined && !hidesValueAt(variable.scope, variable, at)) {
    variable = visibleVariable(variable.scope.upper, name);
  }
  return variable;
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
