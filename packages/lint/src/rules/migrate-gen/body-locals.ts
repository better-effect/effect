import { childNodes, identifierName, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { ContextMember } from '../../kit/text.ts';
import { FUNCTIONS } from './yield-shapes.ts';

/** The context members that an op body can read by name. */
export const CONTEXT_NAMES: readonly ContextMember[] = Object.freeze([
  'use',
  'fail',
  'deps',
  'signal',
  'now',
  'sleep',
  'random',
]);

function patternNames(node: unknown, into: Set<string>): void {
  if (!isRecord(node)) return;
  const name = identifierName(node);
  if (name !== undefined) {
    into.add(name);
    return;
  }
  switch (node['type']) {
    case 'ObjectPattern':
      for (const property of node['properties'] as readonly NodeRecord[]) {
        patternNames(
          property['type'] === 'RestElement' ? property['argument'] : property['value'],
          into,
        );
      }
      return;
    case 'ArrayPattern':
      for (const element of node['elements'] as readonly unknown[]) patternNames(element, into);
      return;
    case 'AssignmentPattern':
      patternNames(node['left'], into);
      return;
    case 'RestElement':
      patternNames(node['argument'], into);
  }
}

/** Names declared by the body itself (not inside nested functions): variables, catch params, function declarations. */
export function bodyLocals(body: NodeRecord): ReadonlySet<string> {
  const names = new Set<string>();
  const walk = (node: NodeRecord): void => {
    for (const child of childNodes(node)) {
      const type = String(child['type']);
      if (type === 'FunctionDeclaration') {
        patternNames(child['id'], names);
        continue;
      }
      if (FUNCTIONS.has(type)) continue;
      if (type === 'VariableDeclarator') patternNames(child['id'], names);
      if (type === 'CatchClause') patternNames(child['param'], names);
      walk(child);
    }
  };
  walk(body);
  return names;
}

/** `name` with its first letter in upper case. */
export function capitalised(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}
