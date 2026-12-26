import type { SourceCode } from '@oxlint/plugins';
import { isRecord, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { coreCalleeOf } from '../../kit/core-callee.ts';
import { callSpecOf, newClassOf, opBlock, queryOf, renamed, textOf } from './suggest.ts';

function queryIn(sourceCode: SourceCode, node: NodeRecord): string | undefined {
  return queryOf(node, coreCalleeOf(sourceCode), undefined, node);
}

export function looksLikeEffect(body: NodeRecord): boolean {
  if (body['type'] === 'CallExpression' || body['type'] === 'Identifier') return true;
  if (body['type'] === 'ConditionalExpression') {
    return [body['consequent'], body['alternate']].some(
      (branch) => isRecord(branch) && looksLikeEffect(branch),
    );
  }
  return false;
}

export function isFunctionNode(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression')
  );
}

function pathText(sourceCode: SourceCode, node: NodeRecord): string {
  return node['type'] === 'Identifier' || node['type'] === 'MemberExpression'
    ? textOf(sourceCode, node)
    : `(${textOf(sourceCode, node)})`;
}

function present(values: readonly (string | undefined)[]): string[] {
  return values.filter((value): value is string => value !== undefined && value !== '');
}

function wrapped(wrapper: string, query: string | undefined): string | undefined {
  return query === undefined ? undefined : `${wrapper}<${query}>`;
}

function expressionBodyOf(fn: NodeRecord): NodeRecord | undefined {
  const body = fn['body'];
  return isRecord(body) && body['type'] !== 'BlockStatement' ? body : undefined;
}

function isPlainFunction(fn: NodeRecord): boolean {
  return fn['async'] !== true && fn['generator'] !== true;
}

export function callbackBody(
  sourceCode: SourceCode,
  source: NodeRecord,
  callback: NodeRecord,
): string | undefined {
  const params = nodesOf(callback['params']);
  const body = expressionBodyOf(callback);
  if (params.length > 1 || body === undefined || !isPlainFunction(callback)) return undefined;
  const bind = params[0] === undefined ? '' : `const ${textOf(sourceCode, params[0])} = `;
  const first = queryIn(sourceCode, source);
  const second = callSpecOf(
    body,
    coreCalleeOf(sourceCode),
    (node) => textOf(sourceCode, node),
    callback,
  );
  return opBlock(
    sourceCode,
    present([wrapped('ErrorOf', first), second?.error]),
    present([wrapped('Deps', first), second?.deps]),
    ['use'],
    [
      `${bind}await use(${textOf(sourceCode, source)});`,
      `return await use(${textOf(sourceCode, body)});`,
    ],
  );
}

export function sequenceBody(
  sourceCode: SourceCode,
  source: NodeRecord,
  next: NodeRecord,
  failure: { readonly klass: string | undefined; readonly text: string } | undefined,
): string {
  const first = queryIn(sourceCode, source);
  const sourceErrors = first === undefined ? [] : [`ErrorOf<${first}>`];
  if (failure !== undefined) {
    return opBlock(
      sourceCode,
      [...sourceErrors, ...present([failure.klass])],
      [],
      ['use', 'fail'],
      [`await use(${textOf(sourceCode, source)});`, `return fail(${failure.text});`],
    );
  }
  const second = queryIn(sourceCode, next);
  return opBlock(
    sourceCode,
    [...sourceErrors, ...(second === undefined ? [] : [`ErrorOf<${second}>`])],
    [
      ...(first === undefined ? [] : [`Deps<${first}>`]),
      ...(second === undefined ? [] : [`Deps<${second}>`]),
    ],
    ['use'],
    [`await use(${textOf(sourceCode, source)});`, `return await use(${textOf(sourceCode, next)});`],
  );
}

interface FunctionLiteralParts {
  readonly param: NodeRecord | undefined;
  readonly body: NodeRecord;
}

function simpleFunctionParts(fn: NodeRecord): FunctionLiteralParts | undefined {
  const params = nodesOf(fn['params']);
  const param = params[0];
  if (params.length > 1 || (param !== undefined && param['type'] !== 'Identifier')) {
    return undefined;
  }
  const body = expressionBodyOf(fn);
  return body === undefined ? undefined : { param, body };
}

function isReference(node: NodeRecord): boolean {
  return node['type'] === 'Identifier' || node['type'] === 'MemberExpression';
}

interface PredicatePlan {
  readonly name: string;
  readonly test: string;
}

function planPredicate(sourceCode: SourceCode, predicate: NodeRecord): PredicatePlan | undefined {
  if (isFunctionNode(predicate)) {
    const parts = simpleFunctionParts(predicate);
    if (parts === undefined) return undefined;
    const name = parts.param === undefined ? 'v' : String(parts.param['name']);
    return { name, test: `!(${textOf(sourceCode, parts.body)})` };
  }
  if (!isReference(predicate)) return undefined;
  return { name: 'v', test: `!${pathText(sourceCode, predicate)}(v)` };
}

interface FailurePlan {
  readonly failure: string;
  readonly klass: string | undefined;
}

function planFailure(
  sourceCode: SourceCode,
  orFail: NodeRecord,
  name: string,
): FailurePlan | undefined {
  if (isFunctionNode(orFail)) {
    const parts = simpleFunctionParts(orFail);
    if (parts === undefined) return undefined;
    const failure =
      parts.param === undefined
        ? textOf(sourceCode, parts.body)
        : renamed(sourceCode, parts.body, String(parts.param['name']), name);
    return { failure, klass: newClassOf(parts.body) };
  }
  if (!isReference(orFail)) return undefined;
  const path = queryIn(sourceCode, orFail);
  return {
    failure: `${pathText(sourceCode, orFail)}(${name})`,
    klass: path === undefined ? undefined : `ReturnType<${path}>`,
  };
}

export function filterBody(
  sourceCode: SourceCode,
  source: NodeRecord,
  predicate: NodeRecord,
  orFail: NodeRecord,
): string | undefined {
  const query = queryIn(sourceCode, source);
  const test = planPredicate(sourceCode, predicate);
  if (test === undefined) return undefined;
  const { name } = test;
  const fail = planFailure(sourceCode, orFail, name);
  if (fail === undefined) return undefined;
  return opBlock(
    sourceCode,
    present([wrapped('ErrorOf', query), fail.klass]),
    present([wrapped('Deps', query)]),
    ['use', 'fail'],
    [
      `const ${name} = await use(${textOf(sourceCode, source)});`,
      `if (${test.test}) return fail(${fail.failure});`,
      `return ${name};`,
    ],
  );
}
