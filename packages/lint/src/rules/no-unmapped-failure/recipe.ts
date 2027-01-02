import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { DEFAULT_EDGE_DIRS } from '../../kit/edges.ts';
import { importedNames } from '../../kit/imports.ts';
import { listOf } from '../../kit/node-guards.ts';
import { nameOfCallee, objectProperty } from '../../kit/options.ts';

export const DEFAULT_ROUTE_FUNCTIONS: readonly string[] = Object.freeze(['opRoute', 'opHandler']);

export const DEFAULT_RECIPE_DIRS: readonly string[] = DEFAULT_EDGE_DIRS;

export interface RecipeOptions {
  readonly routeFunctions: readonly string[];
  readonly recipeDirs: readonly string[];
}

export const DEFAULT_RECIPE_OPTIONS: RecipeOptions = Object.freeze({
  routeFunctions: DEFAULT_ROUTE_FUNCTIONS,
  recipeDirs: DEFAULT_RECIPE_DIRS,
});

export const RECIPE_OPTION_PROPERTIES = Object.freeze({
  routeFunctions: Object.freeze({ type: 'array', items: Object.freeze({ type: 'string' }) }),
  recipeDirs: Object.freeze({ type: 'array', items: Object.freeze({ type: 'string' }) }),
} as const);

function programOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

export function isRecipeCall(call: Node, options: RecipeOptions): boolean {
  const record = asRecord(call);
  if (record['type'] !== 'CallExpression') return false;
  const callee = record['callee'];
  const name = nameOfCallee(callee);
  if (name !== undefined && options.routeFunctions.includes(name)) return true;
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
  const program = programOf(record);
  if (program === undefined) return false;
  const imported = importedNames(asNode(program)).get(String(callee['name']));
  if (imported === undefined) return false;
  return imported.source.split('/').some((segment) => options.recipeDirs.includes(segment));
}

export function failuresProperties(call: Node): readonly NodeRecord[] {
  const args = asRecord(call)['arguments'];
  const found: NodeRecord[] = [];
  if (!Array.isArray(args)) return found;
  for (const argument of listOf(args)) {
    if (!isRecord(argument) || argument['type'] !== 'ObjectExpression') continue;
    const property = objectProperty(argument, 'failures');
    if (property !== undefined) found.push(property);
  }
  return found;
}
