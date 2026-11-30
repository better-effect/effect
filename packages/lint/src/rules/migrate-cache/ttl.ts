import type { Scope, SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { durationToMs } from '../../kit/duration.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

/** Name of the result parameter of a better-effect `ttl` callback. */
export const TTL_RESULT_PARAM = 'result';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

function rangeOfNode(node: NodeRecord): readonly [number, number] {
  const range = node['range'];
  if (Array.isArray(range) && typeof range[0] === 'number' && typeof range[1] === 'number') {
    return [range[0], range[1]];
  }
  return [Number(node['start']), Number(node['end'])];
}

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

/** Collects the edits that turn the body of a TTL callback from Exit/Duration into Result/milliseconds; false when unsupported. */
function collect(
  sourceCode: SourceCode,
  node: NodeRecord,
  param: string | undefined,
  bindings: Bindings,
  edits: Edit[],
): boolean {
  if (node['type'] === 'UnaryExpression' && node['operator'] === '!') {
    const operand = node['argument'];
    if (isRecord(operand) && isSuccessTest(operand, param, bindings)) {
      edits.push({ range: rangeOfNode(node), text: okTest(false) });
      return true;
    }
  }
  const use = resolved(node, bindings);
  if (use?.module === 'Exit') {
    if (isSuccessTest(node, param, bindings)) {
      edits.push({ range: rangeOfNode(node), text: okTest(true) });
      return true;
    }
    return false;
  }
  if (use?.module === 'Duration') {
    const ms = durationToMs(asNode(node), bindings, sourceCode);
    if (ms === undefined) return false;
    edits.push({ range: rangeOfNode(node), text: ms });
    return true;
  }
  const tagTest =
    param === undefined ? undefined : (exitTagTest(node, param) ?? causeTagTest(node, param));
  if (tagTest !== undefined) {
    edits.push({ range: rangeOfNode(node), text: tagTest });
    return true;
  }
  if (node['type'] === 'Literal' && typeof node['value'] === 'string') {
    const ms = durationToMs(asNode(node), bindings, sourceCode);
    if (ms !== undefined) edits.push({ range: rangeOfNode(node), text: ms });
    return true;
  }
  if (param !== undefined && isParamChain(node, param, ['cause', 'error', '_tag'])) {
    edits.push({ range: rangeOfNode(node), text: `${TTL_RESULT_PARAM}.error.name` });
    return true;
  }
  if (node['type'] === 'MemberExpression' && node['computed'] !== true && param !== undefined) {
    const object = node['object'];
    const property = node['property'];
    if (isRecord(object) && object['type'] === 'Identifier' && object['name'] === param) {
      if (isRecord(property) && property['name'] === 'value') {
        edits.push({ range: rangeOfNode(node), text: `${TTL_RESULT_PARAM}.value` });
        return true;
      }
      return false;
    }
  }
  if (node['type'] === 'Identifier' && param !== undefined && node['name'] === param) return false;
  for (const child of childNodes(node)) {
    if (!collect(sourceCode, child, param, bindings, edits)) return false;
  }
  return true;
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
  if (value['type'] !== 'ArrowFunctionExpression' && value['type'] !== 'FunctionExpression') {
    if (value['type'] === 'Identifier') {
      return isNumericConstant(sourceCode, value) ? String(value['name']) : undefined;
    }
    return durationToMs(asNode(value), bindings, sourceCode);
  }
  const params = value['params'] as readonly NodeRecord[];
  const first = params[0];
  if (params.length > 1 || (first !== undefined && first['type'] !== 'Identifier'))
    return undefined;
  const param = first === undefined ? undefined : String(first['name']);
  const edits: Edit[] = [];
  if (first !== undefined) edits.push({ range: rangeOfNode(first), text: TTL_RESULT_PARAM });
  const body = value['body'];
  if (!isRecord(body) || !collect(sourceCode, body, param, bindings, edits)) return undefined;
  const [start, end] = rangeOfNode(value);
  const source = sourceCode.getText(asNode(value));
  let out = '';
  let cursor = start;
  for (const edit of [...edits].sort((a, b) => a.range[0] - b.range[0])) {
    out += source.slice(cursor - start, edit.range[0] - start) + edit.text;
    cursor = edit.range[1];
  }
  return out + source.slice(cursor - start, end - start);
}
