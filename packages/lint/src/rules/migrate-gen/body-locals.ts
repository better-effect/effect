import { childNodes, identifierName, isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { ContextMember } from '../../kit/text.ts';
import { FUNCTIONS } from './yield-shapes.ts';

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
      for (const property of nodesOf(node['properties'])) {
        patternNames(
          property['type'] === 'RestElement' ? property['argument'] : property['value'],
          into,
        );
      }
      return;
    case 'ArrayPattern':
      for (const element of nodesOf(node['elements'])) patternNames(element, into);
      return;
    case 'AssignmentPattern':
      patternNames(node['left'], into);
      return;
    case 'RestElement':
      patternNames(node['argument'], into);
      break;
    default:
  }
}

const NAMED_BY_ID: ReadonlySet<string> = new Set([
  'VariableDeclarator',
  'ClassDeclaration',
  'ClassExpression',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
]);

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
      if (NAMED_BY_ID.has(type)) patternNames(child['id'], names);
      if (type === 'CatchClause') patternNames(child['param'], names);
      walk(child);
    }
  };
  walk(body);
  return names;
}

export function capitalised(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}
