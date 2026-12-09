import type { SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import type { Rewrite } from './enclosing-spec.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { enclosingFunction } from './run-sync.ts';

/** What the rewrite needs from the rule: the run call text and the source text of a node. */
export interface MatchEdgeEnv {
  readonly sourceCode: SourceCode;
  readonly runOf: (operand: NodeRecord, options: NodeRecord | undefined) => string;
}

/** One handler of `Effect.match`: an arrow with a plain parameter and an expression body, or a reference. */
type Handler =
  | { readonly kind: 'arrow'; readonly param: string; readonly body: string }
  | { readonly kind: 'reference'; readonly callee: string };

type Branch = 'ok' | 'failure';
const HANDLER_KEYS: Readonly<Record<string, Branch>> = Object.freeze({
  onSuccess: 'ok',
  onFailure: 'failure',
});
const INDENT = '  ';

function propertyKey(property: NodeRecord): string | undefined {
  if (property['type'] !== 'Property' || property['computed'] === true) return undefined;
  if (property['kind'] !== 'init' || property['method'] === true) return undefined;
  const key = property['key'];
  const literal = isRecord(key) && key['type'] === 'Literal' ? key['value'] : undefined;
  return identifierName(key) ?? (typeof literal === 'string' ? literal : undefined);
}

/** An arrow with one plain parameter, no `async` and an expression body. */
function arrowHandler(value: NodeRecord, sourceCode: SourceCode): Handler | undefined {
  const params = value['params'];
  const body = value['body'];
  if (value['type'] !== 'ArrowFunctionExpression' || value['async'] === true) return undefined;
  if (!Array.isArray(params) || params.length !== 1 || !isRecord(body)) return undefined;
  const [param] = params as readonly unknown[];
  if (!isRecord(param) || param['type'] !== 'Identifier' || body['type'] === 'BlockStatement') {
    return undefined;
  }
  return {
    kind: 'arrow',
    param: sourceCode.getText(asNode(param)),
    body: sourceCode.getText(asNode(body)),
  };
}

function handlerOf(value: unknown, sourceCode: SourceCode): Handler | undefined {
  if (!isRecord(value)) return undefined;
  if (value['type'] === 'Identifier') {
    return { kind: 'reference', callee: sourceCode.getText(asNode(value)) };
  }
  return arrowHandler(value, sourceCode);
}

/** The `onSuccess` and `onFailure` handlers of an object with exactly those two plain properties. */
function handlersOf(
  options: unknown,
  sourceCode: SourceCode,
): Readonly<Record<Branch, Handler>> | undefined {
  const properties = isRecord(options) ? options['properties'] : undefined;
  if (!Array.isArray(properties) || properties.length !== 2) return undefined;
  const found = new Map<Branch, Handler>();
  for (const property of properties as readonly NodeRecord[]) {
    const key = propertyKey(property);
    const branch = key === undefined ? undefined : HANDLER_KEYS[key];
    const handler = handlerOf(property['value'], sourceCode);
    if (branch === undefined || handler === undefined) return undefined;
    found.set(branch, handler);
  }
  const ok = found.get('ok');
  const failure = found.get('failure');
  return ok === undefined || failure === undefined ? undefined : { ok, failure };
}

/** The `return [await] <call>;` statement of `call`, and the returned expression (the call or its `await`). */
function returnOf(call: NodeRecord): { statement: NodeRecord; outer: NodeRecord } | undefined {
  const awaited = parentOf(call);
  const outer = awaited?.['type'] === 'AwaitExpression' ? awaited : call;
  const statement = parentOf(outer);
  const isReturn = statement?.['type'] === 'ReturnStatement' && statement['argument'] === outer;
  return statement !== undefined && isReturn ? { statement, outer } : undefined;
}

/** `return [await] <runPromise call>;` directly inside a block of an async function: that return statement. */
function edgeReturn(call: NodeRecord): NodeRecord | undefined {
  const found = returnOf(call);
  if (found === undefined || !isPlainAsync(enclosingFunction(call))) return undefined;
  if (parentOf(found.statement)?.['type'] !== 'BlockStatement') return undefined;
  // Without `await` the run settles after a `catch` or `finally` of the function has left; the rewrite would not.
  return found.outer === call && insideTry(found.statement) ? undefined : found.statement;
}

/** An async function that is not a generator. */
function isPlainAsync(fn: NodeRecord | undefined): boolean {
  return fn?.['async'] === true && fn['generator'] !== true;
}

/** True when a `try` statement (its block, handler or finalizer) of the same function encloses `node`. */
function insideTry(node: NodeRecord): boolean {
  let ancestor = parentOf(node);
  while (ancestor !== undefined && !isFunctionNode(ancestor)) {
    if (ancestor['type'] === 'TryStatement') return true;
    ancestor = parentOf(ancestor);
  }
  return false;
}

/** A comment inside the statement would be lost; a handler read after the await may not be the one read before. */
function losesMeaning(
  statement: NodeRecord,
  handlers: Readonly<Record<Branch, Handler>>,
  sourceCode: SourceCode,
): boolean {
  if (sourceCode.getCommentsInside(asNode(statement)).length > 0) return true;
  return [handlers.ok, handlers.failure].some(
    (h) => h.kind === 'reference' && isReassigned(sourceCode, h.callee),
  );
}

/** True when the program assigns to or updates an identifier called `name` anywhere. */
function isReassigned(sourceCode: SourceCode, name: string): boolean {
  return descendantsOf(asRecord(sourceCode.ast)).some((node) => {
    const target = node['type'] === 'AssignmentExpression' ? node['left'] : node['argument'];
    const writes = node['type'] === 'AssignmentExpression' || node['type'] === 'UpdateExpression';
    return writes && isRecord(target) && identifierName(target) === name;
  });
}

/** `result`, or the first of `result2`, `result3`, ... that no identifier of the function uses. */
function resultName(fn: NodeRecord): string {
  const used = new Set(
    descendantsOf(fn)
      .map((node) => identifierName(node))
      .filter((name): name is string => name !== undefined),
  );
  for (let n = 1; ; n++) {
    const name = n === 1 ? 'result' : `result${String(n)}`;
    if (!used.has(name)) return name;
  }
}

/** The lines of `case '<branch>'`: the handler applied to the value or the error. */
function caseLines(branch: Branch, handler: Handler, result: string, indent: string): string[] {
  const field = branch === 'ok' ? 'value' : 'error';
  const label = `${indent}case '${branch}':`;
  if (handler.kind === 'reference') {
    return [label, `${indent}${INDENT}return ${handler.callee}(${result}.${field});`];
  }
  return [
    `${label} {`,
    `${indent}${INDENT}const ${handler.param} = ${result}.${field};`,
    `${indent}${INDENT}return ${handler.body};`,
    `${indent}}`,
  ];
}

/** Leading whitespace of the line of `statement`, or undefined when other code starts that line. */
function indentOf(sourceCode: SourceCode, statement: NodeRecord): string | undefined {
  const start = rangeOf(statement)[0];
  const lineStart = sourceCode.text.lastIndexOf('\n', start - 1) + 1;
  const before = sourceCode.text.slice(lineStart, start);
  return before.trim() === '' ? before : undefined;
}

/** The program and options of the match call and the arguments of the run: undefined when the arity is not plain. */
function partsOf(
  call: NodeRecord,
  match: NodeRecord,
): { program: NodeRecord; options: NodeRecord; runArgs: readonly NodeRecord[] } | undefined {
  const args = match['arguments'];
  const runArgs = call['arguments'] as readonly NodeRecord[];
  if (!Array.isArray(args) || args.length !== 2 || runArgs.length > 2) return undefined;
  const [program, options] = args as readonly NodeRecord[];
  const plain = [program, ...runArgs].every((node) => node?.['type'] !== 'SpreadElement');
  return program === undefined || options === undefined || !plain
    ? undefined
    : { program, options, runArgs };
}

/**
 * Rewrite of `return [await] Effect.runPromise(Effect.match(program, { onSuccess, onFailure }))` at the edge of an
 * async function (T-1596): a run and one `switch` on the result kind, where a defect and an abort propagate as
 * `unwrap` does. Undefined for any other shape.
 */
export function matchEdgeRewrite(
  call: NodeRecord,
  match: NodeRecord,
  env: MatchEdgeEnv,
): Rewrite | undefined {
  const parts = partsOf(call, match);
  const statement = edgeReturn(call);
  const fn = enclosingFunction(call);
  if (parts === undefined || statement === undefined) return undefined;
  const { program, options, runArgs } = parts;
  const handlers = handlersOf(options, env.sourceCode);
  const indent = indentOf(env.sourceCode, statement);
  if (handlers === undefined || indent === undefined || fn === undefined) return undefined;
  if (losesMeaning(statement, handlers, env.sourceCode)) return undefined;
  const result = resultName(fn);
  const inner = `${indent}${INDENT}`;
  const text = [
    `const ${result} = await ${env.runOf(program, runArgs[1])};`,
    `${indent}switch (${result}.kind) {`,
    ...caseLines('ok', handlers.ok, result, inner),
    ...caseLines('failure', handlers.failure, result, inner),
    `${inner}case 'defect':`,
    `${inner}${INDENT}throw ${result}.defect;`,
    `${inner}case 'aborted':`,
    `${inner}${INDENT}throw ${result}.reason;`,
    `${inner}default:`,
    `${inner}${INDENT}return ${result} satisfies never;`,
    `${indent}}`,
  ].join('\n');
  return { range: rangeOf(statement), text };
}
