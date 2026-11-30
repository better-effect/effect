import type { SourceCode } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { newClassOf, opBlock, queryOf, renamed, textOf } from './suggest.ts';

/**
 * Syntactic test for a callback body that yields an effect: a call or an identifier, or a conditional with such a branch
 * (a wrong guess is a type error).
 */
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
  return values.filter((value): value is string => value !== undefined);
}

/**
 * Op body for `andThen` / `flatMap` with a function that returns an effect: the source is awaited, bound to the
 * function parameter, then the returned effect is awaited. Undefined for shapes without a rewrite.
 */
export function callbackBody(
  sourceCode: SourceCode,
  source: NodeRecord,
  callback: NodeRecord,
): string | undefined {
  const params = callback['params'] as readonly NodeRecord[];
  const body = callback['body'];
  if (params.length > 1 || !isRecord(body) || body['type'] === 'BlockStatement') return undefined;
  if (callback['async'] === true || callback['generator'] === true) return undefined;
  const bind = params[0] === undefined ? '' : `const ${textOf(sourceCode, params[0])} = `;
  const first = queryOf(source);
  const second = queryOf(body);
  return opBlock(
    present([
      first === undefined ? undefined : `ErrorOf<${first}>`,
      second === undefined ? undefined : `ErrorOf<${second}>`,
    ]),
    present([
      first === undefined ? undefined : `Deps<${first}>`,
      second === undefined ? undefined : `Deps<${second}>`,
    ]),
    ['use'],
    [
      `${bind}await use(${textOf(sourceCode, source)});`,
      `return await use(${textOf(sourceCode, body)});`,
    ],
  );
}

/** Op body for `andThen(a, next)` with an effect value, or `fail(...)` as the second operand. */
export function sequenceBody(
  sourceCode: SourceCode,
  source: NodeRecord,
  next: NodeRecord,
  failure: { readonly klass: string | undefined; readonly text: string } | undefined,
): string {
  const first = queryOf(source);
  const sourceErrors = first === undefined ? [] : [`ErrorOf<${first}>`];
  if (failure !== undefined) {
    return opBlock(
      [...sourceErrors, ...present([failure.klass])],
      [],
      ['use', 'fail'],
      [`await use(${textOf(sourceCode, source)});`, `return fail(${failure.text});`],
    );
  }
  const second = queryOf(next);
  return opBlock(
    [...sourceErrors, ...(second === undefined ? [] : [`ErrorOf<${second}>`])],
    [
      ...(first === undefined ? [] : [`Deps<${first}>`]),
      ...(second === undefined ? [] : [`Deps<${second}>`]),
    ],
    ['use'],
    [`await use(${textOf(sourceCode, source)});`, `return await use(${textOf(sourceCode, next)});`],
  );
}

/** Op body for `filterOrFail(source, predicate, orFail)`; function literals are inlined, references are called. */
export function filterBody(
  sourceCode: SourceCode,
  source: NodeRecord,
  predicate: NodeRecord,
  orFail: NodeRecord,
): string | undefined {
  const query = queryOf(source);
  let name = 'v';
  let test: string;
  let failure: string;
  let klass: string | undefined;
  if (isFunctionNode(predicate)) {
    const params = predicate['params'] as readonly NodeRecord[];
    const param = params[0];
    const body = predicate['body'];
    if (params.length > 1 || (param !== undefined && param['type'] !== 'Identifier')) {
      return undefined;
    }
    if (!isRecord(body) || body['type'] === 'BlockStatement') return undefined;
    if (param !== undefined) name = String(param['name']);
    test = `!(${textOf(sourceCode, body)})`;
  } else if (predicate['type'] === 'Identifier' || predicate['type'] === 'MemberExpression') {
    test = `!${pathText(sourceCode, predicate)}(${name})`;
  } else return undefined;
  if (isFunctionNode(orFail)) {
    const params = orFail['params'] as readonly NodeRecord[];
    const body = orFail['body'];
    const param = params[0];
    if (params.length > 1 || (param !== undefined && param['type'] !== 'Identifier')) {
      return undefined;
    }
    if (!isRecord(body) || body['type'] === 'BlockStatement') return undefined;
    failure =
      param === undefined
        ? textOf(sourceCode, body)
        : renamed(sourceCode, body, String(param['name']), name);
    klass = newClassOf(body);
  } else if (orFail['type'] === 'Identifier' || orFail['type'] === 'MemberExpression') {
    failure = `${pathText(sourceCode, orFail)}(${name})`;
    const path = queryOf(orFail);
    klass = path === undefined ? undefined : `ReturnType<${path}>`;
  } else return undefined;
  return opBlock(
    [...(query === undefined ? [] : [`ErrorOf<${query}>`]), ...present([klass])],
    query === undefined ? [] : [`Deps<${query}>`],
    ['use', 'fail'],
    [
      `const ${name} = await use(${textOf(sourceCode, source)});`,
      `if (${test}) return fail(${failure});`,
      `return ${name};`,
    ],
  );
}
