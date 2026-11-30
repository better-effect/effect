import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { importedNames } from '../../kit/imports.ts';
import { objectProperty } from '../../kit/options.ts';

/** Route function names recognised as recipe calls; a given list replaces this one. */
export const DEFAULT_ROUTE_FUNCTIONS: readonly string[] = ['opRoute', 'opHandler'];

/** Directory names whose modules export recipe functions; a given list replaces this one. */
export const DEFAULT_RECIPE_DIRS: readonly string[] = ['airlocks'];

/** Recipe recognition options shared by `no-unmapped-failure` and `no-leaky-failure-body`. */
export interface RecipeOptions {
  readonly routeFunctions: readonly string[];
  readonly recipeDirs: readonly string[];
}

/** Default recipe options. */
export const DEFAULT_RECIPE_OPTIONS: RecipeOptions = {
  routeFunctions: DEFAULT_ROUTE_FUNCTIONS,
  recipeDirs: DEFAULT_RECIPE_DIRS,
};

/** Schema fragment of the two recipe options. */
export const RECIPE_OPTION_PROPERTIES = {
  routeFunctions: { type: 'array', items: { type: 'string' } },
  recipeDirs: { type: 'array', items: { type: 'string' } },
} as const;

function programOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

function calleeNames(callee: unknown): string | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier') return String(callee['name']);
  if (callee['type'] !== 'MemberExpression' || callee['computed'] === true) return undefined;
  const property = callee['property'];
  return isRecord(property) && property['type'] === 'Identifier'
    ? String(property['name'])
    : undefined;
}

/** True when `call` is a recipe call: its callee is named in `routeFunctions`, or is imported from a module under one of `recipeDirs`. */
export function isRecipeCall(call: Node, options: RecipeOptions): boolean {
  const record = asRecord(call);
  if (record['type'] !== 'CallExpression') return false;
  const callee = record['callee'];
  const name = calleeNames(callee);
  if (name !== undefined && options.routeFunctions.includes(name)) return true;
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
  const program = programOf(record);
  if (program === undefined) return false;
  const imported = importedNames(asNode(program)).get(String(callee['name']));
  if (imported === undefined) return false;
  return imported.source.split('/').some((segment) => options.recipeDirs.includes(segment));
}

/** The `failures` properties of the object-literal arguments of a recipe call (identifier or string key, shorthand included). */
export function failuresProperties(call: Node): readonly NodeRecord[] {
  const args = asRecord(call)['arguments'];
  const found: NodeRecord[] = [];
  if (!Array.isArray(args)) return found;
  for (const argument of args as readonly unknown[]) {
    if (!isRecord(argument) || argument['type'] !== 'ObjectExpression') continue;
    const property = objectProperty(argument, 'failures');
    if (property !== undefined) found.push(property);
  }
  return found;
}
