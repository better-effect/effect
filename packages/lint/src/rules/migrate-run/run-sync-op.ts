import { identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Rewrite } from './enclosing-spec.ts';
import { enclosingFunction } from './run-sync.ts';
import { listOf } from '../../kit/node-guards.ts';

const TEST_CALLBACK_CALLEES: ReadonlySet<string> = new Set([
  'it',
  'test',
  'beforeEach',
  'beforeAll',
  'afterEach',
  'afterAll',
]);

const THROW_MATCHERS: ReadonlySet<string> = new Set(['toThrow', 'toThrowError']);

const DONE_PARAMETER = 'done';

export function isHintedOpCall(operand: NodeRecord, hinted: ReadonlySet<string>): boolean {
  if (operand['type'] !== 'CallExpression') return false;
  const name = identifierName(operand['callee']);
  return name !== undefined && hinted.has(name);
}

function testCalleeName(callee: unknown): string | undefined {
  if (!isRecord(callee)) return undefined;
  return callee['type'] === 'MemberExpression'
    ? identifierName(callee['object'])
    : identifierName(callee);
}

function isTestCallback(fn: NodeRecord): boolean {
  const kind = fn['type'];
  if (kind !== 'ArrowFunctionExpression' && kind !== 'FunctionExpression') return false;
  if (fn['generator'] === true) return false;
  const params = listOf(fn['params']);
  if (params.some((param) => identifierName(param) === DONE_PARAMETER)) return false;
  const call = parentOf(fn);
  if (call?.['type'] !== 'CallExpression') return false;
  const args = listOf(call['arguments']);
  return (
    args[args.length - 1] === fn && TEST_CALLBACK_CALLEES.has(testCalleeName(call['callee']) ?? '')
  );
}

function asyncEdits(fn: NodeRecord | undefined): readonly Rewrite[] | undefined {
  if (fn === undefined) return undefined;
  if (fn['async'] === true) return [];
  if (!isTestCallback(fn)) return undefined;
  const start = rangeOf(fn)[0];
  return [{ range: [start, start], text: 'async ' }];
}

function throwMatcherOf(
  expectCall: NodeRecord,
): { readonly outer: NodeRecord; readonly matcher: string } | undefined {
  const member = parentOf(expectCall);
  if (member?.['object'] !== expectCall || member['computed'] === true) return undefined;
  const matcher = identifierName(member['property']);
  const outer = parentOf(member);
  if (matcher === undefined || !THROW_MATCHERS.has(matcher)) return undefined;
  if (outer?.['callee'] !== member) return undefined;
  return parentOf(outer)?.['type'] === 'ExpressionStatement' ? { outer, matcher } : undefined;
}

function throwAssertionOf(
  call: NodeRecord,
  arrow: NodeRecord,
): { readonly outer: NodeRecord; readonly matcher: string } | undefined {
  if (arrow['type'] !== 'ArrowFunctionExpression' || arrow['body'] !== call) return undefined;
  const expectCall = parentOf(arrow);
  if (expectCall === undefined || identifierName(expectCall['callee']) !== 'expect') {
    return undefined;
  }
  const args = listOf(expectCall['arguments']);
  return args.length === 1 ? throwMatcherOf(expectCall) : undefined;
}

export interface HintedTexts {
  readonly run: string;

  readonly unwrap: string;

  readonly textOf: (node: NodeRecord) => string;
}

export function hintedRunSyncEdits(
  call: NodeRecord,
  texts: HintedTexts,
): readonly Rewrite[] | undefined {
  const fn = enclosingFunction(call);
  if (fn === undefined) return undefined;
  const assertion = throwAssertionOf(call, fn);
  if (assertion === undefined) {
    const direct = asyncEdits(fn);
    return direct === undefined
      ? undefined
      : [...direct, { range: rangeOf(call), text: `${texts.unwrap}(await ${texts.run})` }];
  }
  const host = asyncEdits(enclosingFunction(assertion.outer));
  if (host === undefined) return undefined;
  const args = nodesOf(assertion.outer['arguments']).map(texts.textOf).join(', ');
  const text = `await expect(${texts.run}.then(${texts.unwrap})).rejects.${assertion.matcher}(${args})`;
  return [...host, { range: rangeOf(assertion.outer), text }];
}
