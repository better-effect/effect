import type { Scope, SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { durationToMs } from '../../kit/duration.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

/** Name of the result parameter of a better-effect `ttl` callback. */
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

/** The comparison of the result kind with `'ok'`: equal for a success test, not equal for its negation. */
function okTest(positive: boolean): string {
  return `${TTL_RESULT_PARAM}.kind ${positive ? '===' : '!=='} 'ok'`;
}

const TAG_OPERATORS: ReadonlySet<string> = new Set(['===', '==', '!==', '!=']);

/** The `result.kind` form of a comparison between `<param>._tag` and `'Success'` or `'Failure'`, or undefined for any other node. */
function exitTagTest(node: NodeRecord, param: string): string | undefined {
  if (node['type'] !== 'BinaryExpression' || !TAG_OPERATORS.has(String(node['operator']))) {
    return undefined;
  }
  const sides = [node['left'], node['right']];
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

/** True for the member chain `<param>.<path[0]>.<path[1]>...` read without computed access. */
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

/** The `result.kind` form of a comparison between `<param>.cause._tag` and `'Fail'`, or undefined for any other node. */
function causeTagTest(node: NodeRecord, param: string): string | undefined {
  if (node['type'] !== 'BinaryExpression' || !TAG_OPERATORS.has(String(node['operator']))) {
    return undefined;
  }
  const sides = [node['left'], node['right']];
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

/** True for `Exit.isSuccess(<param>)`. */
function isSuccessTest(node: NodeRecord, param: string | undefined, bindings: Bindings): boolean {
  const use = resolved(node, bindings);
  const args = node['arguments'];
  const first = Array.isArray(args) ? (args[0] as unknown) : undefined;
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

/** What the collection of one callback body reads and writes. */
interface CollectScope {
  readonly sourceCode: SourceCode;
  readonly param: string | undefined;
  readonly bindings: Bindings;
  readonly edits: Edit[];
}

/** One rewrite step: true when it rewrote the node, false when the node blocks the callback, undefined when it does not apply. */
type CollectStep = (node: NodeRecord, scope: CollectScope) => boolean | undefined;

function pushEdit(scope: CollectScope, node: NodeRecord, text: string): true {
  scope.edits.push({ range: rangeOf(node), text });
  return true;
}

/** `!Exit.isSuccess(<param>)`. */
function negatedSuccessStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (node['type'] !== 'UnaryExpression' || node['operator'] !== '!') return undefined;
  const operand = node['argument'];
  return isRecord(operand) && isSuccessTest(operand, scope.param, scope.bindings)
    ? pushEdit(scope, node, okTest(false))
    : undefined;
}

/** Any `Exit` member: only `Exit.isSuccess(<param>)` is supported. */
function exitStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (resolved(node, scope.bindings)?.module !== 'Exit') return undefined;
  return isSuccessTest(node, scope.param, scope.bindings)
    ? pushEdit(scope, node, okTest(true))
    : false;
}

/** Any `Duration` member: converted to milliseconds, or unsupported. */
function durationStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (resolved(node, scope.bindings)?.module !== 'Duration') return undefined;
  const ms = durationToMs(asNode(node), scope.bindings, scope.sourceCode);
  return ms === undefined ? false : pushEdit(scope, node, ms);
}

/** A comparison of `<param>._tag` or `<param>.cause._tag`. */
function tagStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  const param = scope.param;
  const tagTest =
    param === undefined ? undefined : (exitTagTest(node, param) ?? causeTagTest(node, param));
  return tagTest === undefined ? undefined : pushEdit(scope, node, tagTest);
}

/** A string literal: converted when it is duration text, else kept. */
function literalStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  if (node['type'] !== 'Literal' || typeof node['value'] !== 'string') return undefined;
  const ms = durationToMs(asNode(node), scope.bindings, scope.sourceCode);
  if (ms !== undefined) pushEdit(scope, node, ms);
  return true;
}

/** `<param>.cause.error._tag`, read as the error name. */
function errorTagStep(node: NodeRecord, scope: CollectScope): boolean | undefined {
  const param = scope.param;
  if (param === undefined || !isParamChain(node, param, ['cause', 'error', '_tag'])) {
    return undefined;
  }
  return pushEdit(scope, node, `${TTL_RESULT_PARAM}.error.name`);
}

/** `<param>.<member>`: only `value` is supported. */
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

/** The rewrite steps, tried in order on every node. */
const COLLECT_STEPS: readonly CollectStep[] = [
  negatedSuccessStep,
  exitStep,
  durationStep,
  tagStep,
  literalStep,
  errorTagStep,
  paramMemberStep,
];

function collectIn(node: NodeRecord, scope: CollectScope): boolean {
  for (const step of COLLECT_STEPS) {
    const handled = step(node, scope);
    if (handled !== undefined) return handled;
  }
  // Any other read of the parameter (the whole Exit) has no Result form.
  if (node['type'] === 'Identifier' && scope.param !== undefined && node['name'] === scope.param) {
    return false;
  }
  return childNodes(node).every((child) => collectIn(child, scope));
}

/** Collects the edits that turn the body of a TTL callback from Exit/Duration into Result/milliseconds; false when unsupported. */
function collect(
  sourceCode: SourceCode,
  node: NodeRecord,
  param: string | undefined,
  bindings: Bindings,
  edits: Edit[],
): boolean {
  return collectIn(node, { sourceCode, param, bindings, edits });
}

type ScopeArgument = Parameters<SourceCode['getScope']>[0];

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

/** True when the identifier is declared in this file as a `const` with a numeric constant value. */
function isNumericConstant(sourceCode: SourceCode, identifier: NodeRecord): boolean {
  let scope: Scope | null = sourceCode.getScope(asNode(identifier) as unknown as ScopeArgument);
  const name = String(identifier['name']);
  while (scope !== null) {
    const variable = scope.set.get(name);
    if (variable !== undefined) {
      const definition = variable.defs[0];
      const declarator = definition?.node as unknown as NodeRecord | undefined;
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

/** Text of a constant time to live: a numeric constant's name, or the milliseconds of a duration. */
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

/** Text of a time-to-live callback over a `result` instead of an Exit; undefined when its body is not convertible. */
function callbackTtlText(
  sourceCode: SourceCode,
  value: NodeRecord,
  bindings: Bindings,
): string | undefined {
  const params = value['params'] as readonly NodeRecord[];
  const first = params[0];
  if (params.length > 1 || (first !== undefined && first['type'] !== 'Identifier')) {
    return undefined;
  }
  const param = first === undefined ? undefined : String(first['name']);
  const edits: Edit[] =
    first === undefined ? [] : [{ range: rangeOf(first), text: TTL_RESULT_PARAM }];
  const body = value['body'];
  if (!isRecord(body) || !collect(sourceCode, body, param, bindings, edits)) return undefined;
  return applyEdits(sourceCode, rangeOf(value), edits);
}

/**
 * Converts the `timeToLive` value of an Effect cache into the text of a `ttl` option, or undefined when it is not
 * convertible: a constant duration becomes milliseconds (a numeric constant is copied); a callback over an Exit may only use `Exit.isSuccess(exit)`,
 * `exit._tag === 'Success' | 'Failure'`, `exit.cause._tag === 'Fail'`, the error tag `exit.cause.error._tag` (read as `result.error.name`), `exit.value` and duration constructors.
 */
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
