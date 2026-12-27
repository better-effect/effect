import type { Scope, SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { listOf, scopeAt } from '../../kit/node-guards.ts';
import { durationToMs } from '../../kit/duration.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

export const TTL_RESULT_PARAM = 'result';

type Bindings = ReadonlyMap<string, EffectBinding>;

function resolved(node: NodeRecord, bindings: Bindings): ReturnType<typeof resolveEffectMember> {
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'CallExpression') return undefined;
  const target = type === 'CallExpression' ? node['callee'] : node;
  return isRecord(target) && target['type'] === 'MemberExpression'
    ? resolveEffectMember(asNode(target), bindings)
    : undefined;
}

function okTest(positive: boolean): string {
  return `${TTL_RESULT_PARAM}.kind ${positive ? '===' : '!=='} 'ok'`;
}

const TAG_OPERATORS: ReadonlySet<string> = new Set(['===', '==', '!==', '!=']);

function comparedSides(node: NodeRecord): readonly [unknown, unknown] | undefined {
  if (node['type'] !== 'BinaryExpression' || !TAG_OPERATORS.has(String(node['operator']))) {
    return undefined;
  }
  return [node['left'], node['right']];
}

function exitTagTest(node: NodeRecord, param: string): string | undefined {
  const sides = comparedSides(node);
  if (sides === undefined) return undefined;
  const tagSide = sides.find(
    (side) =>
      isRecord(side) &&
      side['type'] === 'MemberExpression' &&
      side['computed'] !== true &&
      isRecord(side['object']) &&
      side['object']['name'] === param &&
      isRecord(side['property']) &&
      side['property']['name'] === '_tag',
  );
  const literal = sides.find(
    (side) =>
      isRecord(side) &&
      side['type'] === 'Literal' &&
      (side['value'] === 'Success' || side['value'] === 'Failure'),
  );
  if (!isRecord(literal) || tagSide === undefined) return undefined;
  const positive = (literal['value'] === 'Success') === String(node['operator']).startsWith('=');
  return positive ? okTest(true) : okTest(false);
}

function isParamChain(node: unknown, param: string, path: readonly string[]): boolean {
  let current = node;
  for (let index = path.length - 1; index >= 0; index -= 1) {
    if (
      !isRecord(current) ||
      current['type'] !== 'MemberExpression' ||
      current['computed'] === true ||
      !isRecord(current['property']) ||
      current['property']['name'] !== path[index]
    ) {
      return false;
    }
    current = current['object'];
  }
  return isRecord(current) && current['type'] === 'Identifier' && current['name'] === param;
}

function causeTagTest(node: NodeRecord, param: string): string | undefined {
  const sides = comparedSides(node);
  if (sides === undefined) return undefined;
  const literal = sides.find((side) => isRecord(side) && side['type'] === 'Literal');
  if (
    !sides.some((side) => isParamChain(side, param, ['cause', '_tag'])) ||
    !isRecord(literal) ||
    literal['value'] !== 'Fail'
  ) {
    return undefined;
  }
  const positive = String(node['operator']).startsWith('=');
  return `${TTL_RESULT_PARAM}.kind ${positive ? '===' : '!=='} 'failure'`;
}

function isSuccessTest(node: NodeRecord, param: string | undefined, bindings: Bindings): boolean {
  const use = resolved(node, bindings);
  const args = node['arguments'];
  const first = listOf(args)[0];
  return (
    use?.module === 'Exit' &&
    use.member === 'isSuccess' &&
    param !== undefined &&
    Array.isArray(args) &&
    args.length === 1 &&
    isRecord(first) &&
    first['type'] === 'Identifier' &&
    first['name'] === param
  );
}

interface CollectScope {
  readonly sourceCode: SourceCode;
  readonly callback: NodeRecord;
  readonly param: string | undefined;
  readonly bindings: Bindings;
  readonly edits: Edit[];
}

type CollectStep = (node: NodeRecord, scope: CollectScope) => boolean | undefined;

function pushEdit(scope: CollectScope, node: NodeRecord, text: string): true {
  scope.edits.push({ range: rangeOf(node), text });
  return true;
}

function negatedSuccessStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (node['type'] !== 'UnaryExpression' || node['operator'] !== '!') return undefined;
  const operand = node['argument'];
  return isRecord(operand) && isSuccessTest(operand, scope.param, scope.bindings)
    ? pushEdit(scope, node, okTest(false))
    : undefined;
}

function exitStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (resolved(node, scope.bindings)?.module !== 'Exit') return undefined;
  return isSuccessTest(node, scope.param, scope.bindings)
    ? pushEdit(scope, node, okTest(true))
    : false;
}

function durationStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (resolved(node, scope.bindings)?.module !== 'Duration') return undefined;
  const ms = durationToMs(asNode(node), scope.bindings, scope.sourceCode);
  return ms === undefined ? false : pushEdit(scope, node, ms);
}

function tagStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  const param = scope.param;
  const tagTest =
    param === undefined ? undefined : (exitTagTest(node, param) ?? causeTagTest(node, param));
  return tagTest === undefined ? undefined : pushEdit(scope, node, tagTest);
}

function passesValueOn(parent: NodeRecord, child: NodeRecord): boolean {
  switch (parent['type']) {
    case 'ConditionalExpression':
      return parent['test'] !== child;
    case 'SequenceExpression':
      return nodesOf(parent['expressions']).at(-1) === child;
    case 'LogicalExpression':
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
      return true;
    default:
      return false;
  }
}

function enclosingFunction(node: NodeRecord): NodeRecord | undefined {
  let current = parentOf(node);
  while (current !== undefined && !isFunctionNode(current)) current = parentOf(current);
  return current;
}

function isReturned(node: NodeRecord, callback: NodeRecord): boolean {
  let current = node;
  let parent = parentOf(current);
  while (parent !== undefined && passesValueOn(parent, current)) {
    current = parent;
    parent = parentOf(current);
  }
  if (parent === callback) return callback['body'] === current;
  return parent?.['type'] === 'ReturnStatement' && enclosingFunction(parent) === callback;
}

function literalStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (node['type'] !== 'Literal' || typeof node['value'] !== 'string') return undefined;
  const ms = durationToMs(asNode(node), scope.bindings, scope.sourceCode);
  if (ms !== undefined) return pushEdit(scope, node, ms);
  return !isReturned(node, scope.callback);
}

function templateStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (node['type'] !== 'TemplateLiteral' || !isReturned(node, scope.callback)) return undefined;
  return false;
}

function errorTagStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  const param = scope.param;
  if (param === undefined || !isParamChain(node, param, ['cause', 'error', '_tag'])) {
    return undefined;
  }
  return pushEdit(scope, node, `${TTL_RESULT_PARAM}.error.name`);
}

function paramMemberStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  const param = scope.param;
  if (node['type'] !== 'MemberExpression' || node['computed'] === true || param === undefined) {
    return undefined;
  }
  const object = node['object'];
  const property = node['property'];
  if (!isRecord(object) || object['type'] !== 'Identifier' || object['name'] !== param) {
    return undefined;
  }
  return isRecord(property) && property['name'] === 'value'
    ? pushEdit(scope, node, `${TTL_RESULT_PARAM}.value`)
    : false;
}

const COLLECT_STEPS: readonly CollectStep[] = Object.freeze([
  negatedSuccessStep,
  exitStep,
  durationStep,
  tagStep,
  literalStep,
  templateStep,
  errorTagStep,
  paramMemberStep,
]);

function collectIn(node: NodeRecord, scope: CollectScope): boolean {
  for (const step of COLLECT_STEPS) {
    const handled = step(node, scope);
    if (handled !== undefined) return handled;
  }
  if (node['type'] === 'Identifier' && scope.param !== undefined && node['name'] === scope.param) {
    return false;
  }
  return childNodes(node).every((child) => collectIn(child, scope));
}

const ARITHMETIC: ReadonlySet<string> = new Set(['+', '-', '*', '/', '**']);

function isNumericExpression(node: unknown): boolean {
  if (!isRecord(node)) return false;
  if (node['type'] === 'Literal') return typeof node['value'] === 'number';
  if (node['type'] === 'UnaryExpression') {
    return node['operator'] === '-' && isNumericExpression(node['argument']);
  }
  return (
    node['type'] === 'BinaryExpression' &&
    ARITHMETIC.has(String(node['operator'])) &&
    isNumericExpression(node['left']) &&
    isNumericExpression(node['right'])
  );
}

function isNumericConstant(sourceCode: SourceCode, identifier: NodeRecord): boolean {
  let scope: Scope | null = scopeAt(sourceCode, identifier);
  const name = String(identifier['name']);
  while (scope !== null) {
    const variable = scope.set.get(name);
    if (variable !== undefined) {
      const definition = variable.defs[0];
      const definitionNode: unknown = definition?.node;
      const declarator = isRecord(definitionNode) ? definitionNode : undefined;
      return (
        definition?.type === 'Variable' &&
        declarator !== undefined &&
        isNumericExpression(declarator['init'])
      );
    }
    scope = scope.upper;
  }
  return false;
}

function constantTtlText(
  sourceCode: SourceCode,
  value: NodeRecord,
  bindings: Bindings,
): string | undefined {
  if (value['type'] === 'Identifier') {
    return isNumericConstant(sourceCode, value) ? String(value['name']) : undefined;
  }
  return durationToMs(asNode(value), bindings, sourceCode);
}

function callbackTtlText(
  sourceCode: SourceCode,
  value: NodeRecord,
  bindings: Bindings,
): string | undefined {
  const params = nodesOf(value['params']);
  const first = params[0];
  if (params.length > 1 || (first !== undefined && first['type'] !== 'Identifier')) {
    return undefined;
  }
  const param = first === undefined ? undefined : String(first['name']);
  const edits: Edit[] =
    first === undefined ? [] : [{ range: rangeOf(first), text: TTL_RESULT_PARAM }];
  const body = value['body'];
  const scope: CollectScope = { sourceCode, callback: value, param, bindings, edits };
  if (!isRecord(body) || !collectIn(body, scope)) return undefined;
  return applyEdits(sourceCode, rangeOf(value), edits);
}

export function ttlText(
  sourceCode: SourceCode,
  value: NodeRecord,
  bindings: Bindings,
): string | undefined {
  const isCallback =
    value['type'] === 'ArrowFunctionExpression' || value['type'] === 'FunctionExpression';
  return isCallback
    ? callbackTtlText(sourceCode, value, bindings)
    : constantTtlText(sourceCode, value, bindings);
}
