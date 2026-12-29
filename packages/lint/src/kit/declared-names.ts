import { isRecord, nodesOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';

const WRAPPED_PATTERN_KEY: ReadonlyMap<string, string> = new Map([
  ['AssignmentPattern', 'left'],
  ['RestElement', 'argument'],
  ['TSParameterProperty', 'parameter'],
]);

export function patternNames(pattern: unknown, into: Set<string>): void {
  if (!isRecord(pattern)) return;
  const type = String(pattern['type']);
  if (type === 'Identifier') {
    if (typeof pattern['name'] === 'string') into.add(pattern['name']);
  } else if (type === 'ObjectPattern') {
    for (const property of nodesOf(pattern['properties'])) {
      patternNames(property['type'] === 'Property' ? property['value'] : property, into);
    }
  } else if (type === 'ArrayPattern') {
    for (const element of nodesOf(pattern['elements'])) patternNames(element, into);
  } else {
    const key = WRAPPED_PATTERN_KEY.get(type);
    if (key !== undefined) patternNames(pattern[key], into);
  }
}

export function declarationNames(statement: NodeRecord, into: Set<string>): void {
  if (statement['type'] === 'VariableDeclaration') {
    for (const declarator of nodesOf(statement['declarations'])) {
      patternNames(declarator['id'], into);
    }
  } else if (
    statement['type'] === 'FunctionDeclaration' ||
    statement['type'] === 'ClassDeclaration'
  ) {
    patternNames(statement['id'], into);
  } else if (
    statement['type'] === 'ExportNamedDeclaration' ||
    statement['type'] === 'ExportDefaultDeclaration'
  ) {
    if (isRecord(statement['declaration'])) declarationNames(statement['declaration'], into);
  }
}
