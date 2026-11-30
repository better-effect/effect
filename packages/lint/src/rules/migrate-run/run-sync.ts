import type { Scope, SourceCode } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

type ScopeArgument = Parameters<SourceCode['getScope']>[0];

/** Name of the function whose body builds an op. */
const OP_BUILDER_NAME = 'op';

function containsOpOrYield(node: NodeRecord): boolean {
  const stack: NodeRecord[] = [node];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current['type'] === 'YieldExpression') return true;
    const callee = current['callee'];
    if (
      current['type'] === 'CallExpression' &&
      isRecord(callee) &&
      callee['type'] === 'Identifier' &&
      isEmitted(callee['name'], OP_BUILDER_NAME)
    ) {
      return true;
    }
    stack.push(...childNodes(current));
  }
  return false;
}

function isPlainFunction(fn: NodeRecord): boolean {
  const body = fn['body'];
  return (
    isRecord(body) && fn['async'] !== true && fn['generator'] !== true && !containsOpOrYield(body)
  );
}

/** The variable `name` resolves to from `scope` outwards, or undefined. */
export function findVariable(
  scope: Scope | null,
  name: string,
): Scope['variables'][number] | undefined {
  for (let current = scope; current !== null; current = current.upper) {
    const found = current.set.get(name);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * True when `call` calls a function declared in this file that is already plain: a function declaration or a
 * `const` arrow / function expression that is neither async nor a generator and whose body has no `op(...)`
 * call and no `yield` (so migrate-gen has already converted it).
 */
export function callsSyncPlainFunction(sourceCode: SourceCode, call: NodeRecord): boolean {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
  const scope = sourceCode.getScope(asNode(call) as unknown as ScopeArgument);
  const variable = findVariable(scope, String(callee['name']));
  const definition = variable?.defs[0];
  if (definition === undefined) return false;
  const node = definition.node as unknown as NodeRecord;
  if (definition.type === 'FunctionName') return isPlainFunction(node);
  if (definition.type !== 'Variable') return false;
  const init = node['init'];
  return (
    isRecord(init) &&
    (init['type'] === 'ArrowFunctionExpression' || init['type'] === 'FunctionExpression') &&
    isPlainFunction(init)
  );
}

/** Nearest enclosing function of a node, or undefined at the top level. */
export function enclosingFunction(node: NodeRecord): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined) {
    const type = current['type'];
    if (
      type === 'FunctionDeclaration' ||
      type === 'FunctionExpression' ||
      type === 'ArrowFunctionExpression'
    ) {
      return current;
    }
    current = parentOf(current);
  }
  return undefined;
}
