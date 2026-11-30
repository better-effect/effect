import { isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { identifierName } from '../migrate-services/edits.ts';
import type { Rewrite } from './enclosing-spec.ts';
import { enclosingFunction } from './run-sync.ts';

/** Callees whose last argument is a test or hook callback (`it`, `test`, `beforeEach`, ... and their `.only` / `.skip`). */
const TEST_CALLBACK_CALLEES: ReadonlySet<string> = new Set([
  'it',
  'test',
  'beforeEach',
  'beforeAll',
  'afterEach',
  'afterAll',
]);

/** Matchers that assert a synchronous throw; the async spelling is `await expect(promise).rejects.<matcher>`. */
const THROW_MATCHERS: ReadonlySet<string> = new Set(['toThrow', 'toThrowError']);

/** Parameter name of the callback style of a test runner: making such a callback async breaks it. */
const DONE_PARAMETER = 'done';

/** True when `operand` calls a bare name that the CLI importer scan lists as an op (T-1410). */
export function isHintedOpCall(operand: NodeRecord, hinted: ReadonlySet<string>): boolean {
  if (operand['type'] !== 'CallExpression') return false;
  const name = identifierName(operand['callee']);
  return name !== undefined && hinted.has(name);
}

/** Name a test callee is known by: `it`, or `it` for `it.only` / `it.skip`. */
function testCalleeName(callee: unknown): string | undefined {
  if (!isRecord(callee)) return undefined;
  return callee['type'] === 'MemberExpression'
    ? identifierName(callee['object'])
    : identifierName(callee);
}

/** True for an arrow or function expression that is the last argument of a test or hook call and takes no `done`. */
function isTestCallback(fn: NodeRecord): boolean {
  const kind = fn['type'];
  if (kind !== 'ArrowFunctionExpression' && kind !== 'FunctionExpression') return false;
  if (fn['generator'] === true) return false;
  const params = fn['params'] as readonly unknown[];
  if (params.some((param) => identifierName(param) === DONE_PARAMETER)) return false;
  const call = parentOf(fn);
  if (call?.['type'] !== 'CallExpression') return false;
  const args = call['arguments'] as readonly unknown[];
  return (
    args[args.length - 1] === fn && TEST_CALLBACK_CALLEES.has(testCalleeName(call['callee']) ?? '')
  );
}

/** The edits that make `fn` async: none when it already is, undefined when its async-ness is not safe to change. */
function asyncEdits(fn: NodeRecord | undefined): readonly Rewrite[] | undefined {
  if (fn === undefined) return undefined;
  if (fn['async'] === true) return [];
  if (!isTestCallback(fn)) return undefined;
  const start = rangeOf(fn)[0];
  return [{ range: [start, start], text: 'async ' }];
}

/** The matcher call `expect(...).toThrow(...)` that `expectCall` is the subject of, with the matcher name. */
function throwMatcherOf(
  expectCall: NodeRecord,
): { readonly outer: NodeRecord; readonly matcher: string } | undefined {
  const member = parentOf(expectCall);
  if (member === undefined || member['object'] !== expectCall || member['computed'] === true) {
    return undefined;
  }
  const matcher = identifierName(member['property']);
  const outer = parentOf(member);
  if (matcher === undefined || !THROW_MATCHERS.has(matcher)) return undefined;
  if (outer === undefined || outer['callee'] !== member) return undefined;
  return parentOf(outer)?.['type'] === 'ExpressionStatement' ? { outer, matcher } : undefined;
}

/** The `expect(() => <call>).toThrow(...)` statement around `call`: its outer call and the matcher name. */
function throwAssertionOf(
  call: NodeRecord,
  arrow: NodeRecord,
): { readonly outer: NodeRecord; readonly matcher: string } | undefined {
  if (arrow['type'] !== 'ArrowFunctionExpression' || arrow['body'] !== call) return undefined;
  const expectCall = parentOf(arrow);
  if (expectCall === undefined || identifierName(expectCall['callee']) !== 'expect') {
    return undefined;
  }
  const args = expectCall['arguments'] as readonly unknown[];
  return args.length === 1 ? throwMatcherOf(expectCall) : undefined;
}

/** What the rewrite of a hinted site needs from the rule: the texts it writes. */
export interface HintedTexts {
  /** `run(op, {}[, options])` of the call. */
  readonly run: string;
  /** Local name of `unwrap`. */
  readonly unwrap: string;
  /** Source text of a node. */
  readonly textOf: (node: NodeRecord) => string;
}

/**
 * Edits that run a hinted `Effect.runSync(op(...))` in a function that is not async (T-1410): the site becomes
 * `unwrap(await run(...))`, an `expect(() => ...).toThrow(...)` statement becomes `await expect(run(...).then(unwrap))
 * .rejects.toThrow(...)`, and the test or hook callback around it becomes async. Undefined when that function is
 * not a test callback (an exported function, a getter, an array callback), so the caller keeps the fallback.
 */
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
  const args = (assertion.outer['arguments'] as readonly NodeRecord[]).map(texts.textOf).join(', ');
  const text = `await expect(${texts.run}.then(${texts.unwrap})).rejects.${assertion.matcher}(${args})`;
  return [...host, { range: rangeOf(assertion.outer), text }];
}
