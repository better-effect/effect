import type { SourceCode } from '@oxlint/plugins';
import { emittedName } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { contextAccessOf, localNameOf } from '../../kit/core-ops.ts';
import { canIntroduceName } from '../../kit/names.ts';
import { withOpName } from '../../kit/op-naming.ts';
import { wrapTernary } from '../migrate-run/exit-usage.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];
type ScopeArgument = Parameters<SourceCode['getScope']>[0];

/** Base of the name given to the settled outcome. */
export const OUTCOME_BASE = 'o';

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Result of planning a `catchCause` / `catchAllCause` rewrite. */
export type CausePlan =
  | { readonly kind: 'fallback' }
  | { readonly kind: 'fix'; readonly range: readonly [number, number]; readonly text: string };

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function entityPath(node: unknown): string | undefined {
  if (!isRecord(node)) return undefined;
  const name = nameOf(node);
  if (name !== undefined) return name;
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const object = entityPath(node['object']);
  const property = nameOf(node['property']);
  return object === undefined || property === undefined ? undefined : `${object}.${property}`;
}

/** Type query of an operand: `typeof x` for a path, `ReturnType<typeof f>` for a call of a path. */
export function queryOf(node: NodeRecord): string | undefined {
  if (node['type'] === 'CallExpression') {
    const path = entityPath(node['callee']);
    return path === undefined ? undefined : `ReturnType<typeof ${path}>`;
  }
  const path = entityPath(node);
  return path === undefined ? undefined : `typeof ${path}`;
}

/** Type query of a function value: `ReturnType<typeof f>` for a path, undefined otherwise. */
export function returnQueryOf(node: NodeRecord): string | undefined {
  const path = entityPath(node);
  return path === undefined ? undefined : `ReturnType<typeof ${path}>`;
}

function memberOf(call: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(call) || call['type'] !== 'CallExpression' || !isRecord(call['callee'])) {
    return undefined;
  }
  const callee = call['callee'];
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  const used = resolveEffectMember(asNode(callee), bindings);
  return used === undefined ? undefined : `${used.module}.${used.member}`;
}

function soleArgument(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'];
  if (!Array.isArray(args) || args.length !== 1) return undefined;
  const first: unknown = args[0];
  return isRecord(first) ? first : undefined;
}

function indentOf(sourceCode: SourceCode, node: NodeRecord): string {
  const [start] = rangeOf(node);
  const text = sourceCode.text;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, start))?.[0] ?? '';
}

/** Every node below `root`, not entering nested functions. */
function ownNodes(root: NodeRecord): readonly NodeRecord[] {
  const out: NodeRecord[] = [];
  const stack = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    out.push(current);
    if (!FUNCTION_TYPES.has(String(current['type']))) stack.push(...childNodes(current));
  }
  return out;
}

function allIdentifierNames(root: NodeRecord, into: Set<string>): void {
  const stack: NodeRecord[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    const name = nameOf(current);
    if (name !== undefined) into.add(name);
    stack.push(...childNodes(current));
  }
}

function applyEdits(source: string, start: number, end: number, edits: readonly Edit[]): string {
  const sorted = [...edits].sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
  let out = '';
  let cursor = start;
  for (const edit of sorted) {
    out += source.slice(cursor, edit.range[0]) + edit.text;
    cursor = edit.range[1];
  }
  return out + source.slice(cursor, end);
}

/** Statement `return ...;` that a guard `if` runs (the `if` has no `else`), or undefined. */
function guardReturn(statement: NodeRecord | undefined): NodeRecord | undefined {
  if (
    statement === undefined ||
    statement['type'] !== 'IfStatement' ||
    statement['alternate'] !== null
  ) {
    return undefined;
  }
  const consequent = statement['consequent'];
  const returned =
    isRecord(consequent) && consequent['type'] === 'BlockStatement'
      ? (consequent['body'] as readonly NodeRecord[])[0]
      : consequent;
  return isRecord(returned) && returned['type'] === 'ReturnStatement' ? returned : undefined;
}

/** True for `member(cause)`: a call of the Effect member whose sole argument is the cause parameter. */
function isCauseCall(
  node: unknown,
  member: string,
  cause: string,
  bindings: Bindings,
): node is NodeRecord {
  return (
    isRecord(node) && memberOf(node, bindings) === member && nameOf(soleArgument(node)) === cause
  );
}

/** The interrupt guard: `if (Cause.hasInterruptsOnly(c)) return Effect.failCause(c);` (statement and the two calls). */
function guardOf(
  statement: NodeRecord | undefined,
  cause: string,
  bindings: Bindings,
): { readonly test: NodeRecord; readonly rethrow: NodeRecord } | undefined {
  const returned = guardReturn(statement);
  if (statement === undefined || returned === undefined) return undefined;
  const test = statement['test'];
  const rethrow = returned['argument'];
  if (
    !isCauseCall(test, 'Cause.hasInterruptsOnly', cause, bindings) ||
    !isCauseCall(rethrow, 'Effect.failCause', cause, bindings)
  ) {
    return undefined;
  }
  return { test, rethrow };
}

function enclosingFunction(from: NodeRecord): NodeRecord | undefined {
  let current = parentOf(from);
  while (current !== undefined && !FUNCTION_TYPES.has(String(current['type']))) {
    current = parentOf(current);
  }
  return current;
}

type Variable = ReturnType<SourceCode['getDeclaredVariables']>[number];
type Guard = { readonly test: NodeRecord; readonly rethrow: NodeRecord };

/** Local names the rewritten body calls the op context members by. */
interface ContextNames {
  readonly use: string;
  readonly fail: string;
}

/** The names of an op context that is written together with the body (`{ use, fail }`). */
const DEFAULT_NAMES: ContextNames = { use: 'use', fail: 'fail' };

/** An op body that already provides `use`: the `return` that holds the catch, and the names the body binds. */
interface InlineSite {
  readonly statement: NodeRecord;
  readonly names: ContextNames;
  readonly hasFail: boolean;
}

/** The pieces of a `catchCause(op, (cause) => ...)` call that can be rewritten. */
interface ParsedCatch {
  readonly operand: NodeRecord;
  readonly handler: NodeRecord;
  readonly param: NodeRecord;
  readonly cause: string;
  readonly variable: Variable;
  readonly body: NodeRecord;
}

/** The sole parameter of a handler, or undefined when it has none or several. */
function soleParam(handler: NodeRecord): NodeRecord | undefined {
  const params = handler['params'];
  return Array.isArray(params) && params.length === 1 ? (params[0] as NodeRecord) : undefined;
}

/** Operand and handler of a two-argument call whose handler is a sync arrow with one parameter. */
function handlerShape(call: NodeRecord): [NodeRecord, NodeRecord, NodeRecord] | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const [operand, handler] = args;
  if (args.length !== 2 || operand === undefined || handler === undefined) return undefined;
  if (operand['type'] === 'SpreadElement' || handler['type'] !== 'ArrowFunctionExpression') {
    return undefined;
  }
  const param = handler['async'] === true ? undefined : soleParam(handler);
  return param === undefined ? undefined : [operand, handler, param];
}

function parseCatch(sourceCode: SourceCode, call: NodeRecord): ParsedCatch | undefined {
  const shape = handlerShape(call);
  if (shape === undefined) return undefined;
  const [operand, handler, param] = shape;
  const cause = nameOf(param);
  if (cause === undefined) return undefined;
  const variable = sourceCode
    .getDeclaredVariables(handler as unknown as DeclaredNode)
    .find((candidate) => candidate.name === cause);
  const body = handler['body'];
  if (variable === undefined || !isRecord(body)) return undefined;
  return { operand, handler, param, cause, variable, body };
}

/** The outcome name: `o`, or `o2`, `o3`, ... when taken in the handler, the operand or the scope. */
function freshOutcome(sourceCode: SourceCode, call: NodeRecord, parsed: ParsedCatch): string {
  const taken = new Set<string>();
  allIdentifierNames(parsed.handler, taken);
  allIdentifierNames(parsed.operand, taken);
  const scope = sourceCode.getScope(asNode(call) as unknown as ScopeArgument);
  let outcome = OUTCOME_BASE;
  for (let counter = 2; taken.has(outcome) || !canIntroduceName(scope, outcome); counter += 1) {
    outcome = `${OUTCOME_BASE}${String(counter)}`;
  }
  return outcome;
}

/** True when a reference of the cause is one of the two calls of the leading guard. */
function isGuardUse(
  guard: Guard | undefined,
  parent: NodeRecord | undefined,
  member: string | undefined,
): boolean {
  if (guard === undefined || (parent !== guard.test && parent !== guard.rethrow)) return false;
  return member === 'Cause.hasInterruptsOnly' || member === 'Effect.failCause';
}

/**
 * Edits for every use of the cause: `Cause.squash(cause)` becomes the outcome's error. Undefined when the cause is
 * used any other way. After the settle checks only the kinds with a member are left; each squash reads all of them.
 */
function squashEdits(
  parsed: ParsedCatch,
  guard: Guard | undefined,
  bindings: Bindings,
  outcome: string,
): Edit[] | undefined {
  const edits: Edit[] = [];
  const failureOrDefect = `${outcome}.kind === 'defect' ? ${outcome}.defect : ${outcome}.error`;
  const replacement =
    guard === undefined
      ? `${outcome}.kind === 'aborted' ? ${outcome}.reason : ${failureOrDefect}`
      : failureOrDefect;
  for (const reference of parsed.variable.references) {
    const identifier = reference.identifier as unknown as NodeRecord;
    if (identifier === parsed.param) continue;
    const parent = parentOf(identifier);
    const member = parent === undefined ? undefined : memberOf(parent, bindings);
    if (parent !== undefined && member === 'Cause.squash' && soleArgument(parent) === identifier) {
      edits.push({ range: rangeOf(parent), text: wrapTernary(parent, replacement) });
    } else if (!isGuardUse(guard, parent, member)) {
      return undefined;
    }
  }
  return edits;
}

/** Every `return` of a block body (after the guard), not entering nested functions. */
function returnStatements(statements: readonly NodeRecord[], skip: number): readonly NodeRecord[] {
  const returns: NodeRecord[] = [];
  for (const statement of statements.slice(skip)) {
    if (statement['type'] === 'ReturnStatement') returns.push(statement);
    for (const node of ownNodes(statement)) {
      if (node['type'] === 'ReturnStatement') returns.push(node);
    }
  }
  return returns;
}

/** Edit for a returned `Effect.fail(new C(..))`: `fail(..)`, remembering the class `C`. */
function mapFail(
  value: NodeRecord,
  wrapped: NodeRecord,
  names: ContextNames,
  edits: Edit[],
  errors: string[],
): void {
  const callee = value['callee'];
  if (isRecord(callee)) edits.push({ range: rangeOf(callee), text: names.fail });
  const klass = wrapped['type'] === 'NewExpression' ? entityPath(wrapped['callee']) : undefined;
  if (klass !== undefined && !errors.includes(klass)) errors.push(klass);
}

/** Edits for one returned value: unwrap `Effect.succeed`, turn `Effect.fail` into `fail`, else `await use(..)`. */
function mapReturned(
  value: NodeRecord,
  bindings: Bindings,
  names: ContextNames,
  edits: Edit[],
  errors: string[],
): void {
  const shape = memberOf(value, bindings);
  const wrapped = soleArgument(value);
  const [start, end] = rangeOf(value);
  if (shape === 'Effect.succeed' && wrapped !== undefined) {
    const [argStart, argEnd] = rangeOf(wrapped);
    edits.push({ range: [start, argStart], text: '' }, { range: [argEnd, end], text: '' });
  } else if (shape === 'Effect.fail' && wrapped !== undefined) {
    mapFail(value, wrapped, names, edits, errors);
  } else {
    edits.push(
      { range: [start, start], text: `await ${names.use}(` },
      { range: [end, end], text: ')' },
    );
  }
}

/** Edits for every value the handler returns: each `return` of a block body, or the expression of an arrow body. */
function mapAllReturned(
  body: NodeRecord,
  statements: readonly NodeRecord[],
  skip: number,
  bindings: Bindings,
  names: ContextNames,
  edits: Edit[],
  errors: string[],
): void {
  if (body['type'] !== 'BlockStatement') {
    mapReturned(body, bindings, names, edits, errors);
    return;
  }
  for (const statement of returnStatements(statements, skip)) {
    const value = statement['argument'];
    if (isRecord(value)) mapReturned(value, bindings, names, edits, errors);
  }
}

/** The settle lines that start the rewritten body. */
function preludeOf(
  operandText: string,
  outcome: string,
  hasGuard: boolean,
  settleName: string,
  useName: string,
): readonly string[] {
  return [
    `const ${outcome} = await ${useName}(${settleName}(${operandText}));`,
    `if (${outcome}.kind === 'ok') return ${outcome}.value;`,
    ...(hasGuard ? [`if (${outcome}.kind === 'aborted') throw ${outcome}.reason;`] : []),
  ];
}

/** The rewritten handler body as lines, and the indent its source lines had. */
function bodyLinesOf(
  sourceCode: SourceCode,
  body: NodeRecord,
  statements: readonly NodeRecord[],
  first: NodeRecord | undefined,
  edits: readonly Edit[],
): { readonly lines: readonly string[]; readonly sourceIndent: string } {
  const source = sourceCode.text;
  if (body['type'] !== 'BlockStatement') {
    const [from, to] = rangeOf(body);
    return { lines: [`return ${applyEdits(source, from, to, edits)};`], sourceIndent: '' };
  }
  const last = statements[statements.length - 1];
  if (first === undefined || last === undefined) return { lines: [], sourceIndent: '' };
  const [from] = rangeOf(first);
  const [, to] = rangeOf(last);
  return {
    lines: applyEdits(source, from, to, edits).split('\n'),
    sourceIndent: indentOf(sourceCode, first),
  };
}

/** The `return` statement that holds `await <use>(<call>)`, when `use` is the call's own wrapper callee. */
function returnedUseOf(call: NodeRecord, useName: string): NodeRecord | undefined {
  const callParent = parentOf(call);
  if (callParent?.['type'] !== 'CallExpression' || nameOf(callParent['callee']) !== useName) {
    return undefined;
  }
  const awaited = parentOf(callParent);
  if (awaited?.['type'] !== 'AwaitExpression') return undefined;
  const returnStatement = parentOf(awaited);
  return returnStatement?.['type'] === 'ReturnStatement' ? returnStatement : undefined;
}

/**
 * The op body that returns `await <use>(<call>)` and destructures `use` from its context under any local name
 * (`{ use: step }`, a name another rule renamed), with the names the rewritten body must call.
 */
function inlineSiteOf(call: NodeRecord): InlineSite | undefined {
  const fn = enclosingFunction(call);
  const params = fn?.['params'];
  const param = Array.isArray(params) ? (params[0] as NodeRecord | undefined) : undefined;
  if (fn === undefined || param?.['type'] !== 'ObjectPattern') return undefined;
  if (contextAccessOf(fn, 'use') === undefined) return undefined;
  const names = { use: localNameOf(fn, 'use'), fail: localNameOf(fn, 'fail') };
  const statement = returnedUseOf(call, names.use);
  return statement === undefined
    ? undefined
    : { statement, names, hasFail: contextAccessOf(fn, 'fail') !== undefined };
}

/** Joins prelude and body lines, re-indenting the body lines from the source indent to `bodyIndent`. */
function joinLines(
  prelude: readonly string[],
  bodyLines: readonly string[],
  sourceIndent: string,
  bodyIndent: string,
  inline: boolean,
): string {
  const reindented = bodyLines.map((line, index) => {
    if (index === 0) return line;
    return line.startsWith(sourceIndent) ? `${bodyIndent}${line.slice(sourceIndent.length)}` : line;
  });
  const lines = [...prelude, ...(reindented.length === 0 ? [] : [reindented[0] ?? ''])]
    .map((line) => `${bodyIndent}${line}`)
    .concat(reindented.slice(1));
  const joined = lines.join('\n');
  return inline ? joined.slice(bodyIndent.length) : joined;
}

/** The `op<{ errors; deps }>` type arguments for the classes the handler fails with. */
function opSpec(errors: readonly string[], operand: NodeRecord): string {
  if (errors.length === 0) return '';
  const operandQuery = queryOf(operand);
  const deps = operandQuery === undefined ? '' : `; deps: Deps<${operandQuery}>`;
  return `<{ errors: ${errors.join(' | ')}${deps} }>`;
}

const FALLBACK: CausePlan = { kind: 'fallback' };

/** What every rendering of one `catchCause` call shares: the parsed call, its guard, the outcome name and the squash edits. */
interface CatchEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  readonly call: NodeRecord;
  readonly parsed: ParsedCatch;
  readonly guard: Guard | undefined;
  readonly outcome: string;
  readonly squash: readonly Edit[];
  readonly opName: string;
}

/** The settle statements of `parsed` as one text, with the errors the handler fails with. */
function settleStatements(
  env: CatchEnv,
  names: ContextNames,
  site: InlineSite | undefined,
): { readonly joined: string; readonly errors: readonly string[]; readonly usesFail: boolean } {
  const { sourceCode, call, parsed, guard, outcome } = env;
  const { operand, body } = parsed;
  const statements =
    body['type'] === 'BlockStatement' ? (body['body'] as readonly NodeRecord[]) : [];
  const skip = guard === undefined ? 0 : 1;
  const edits = [...env.squash];
  const errors: string[] = [];
  mapAllReturned(body, statements, skip, env.bindings, names, edits, errors);
  const usesFail = errors.length > 0 || edits.some((edit) => edit.text === names.fail);
  const prelude = preludeOf(
    sourceCode.getText(asNode(operand)),
    outcome,
    guard !== undefined,
    emittedName(sourceCode, 'settle'),
    names.use,
  );
  const { lines, sourceIndent } = bodyLinesOf(
    sourceCode,
    body,
    statements,
    statements[skip],
    edits,
  );
  const indent = indentOf(sourceCode, site?.statement ?? call);
  const bodyIndent = site === undefined ? `${indent}  ` : indent;
  return {
    joined: joinLines(prelude, lines, sourceIndent, bodyIndent, site !== undefined),
    errors,
    usesFail,
  };
}

/**
 * Renders the settle body with the context names `names`. With an inline `site` the statements replace its `return`;
 * undefined when the body needs `fail` and the site's context has none (the caller then writes an op of its own).
 */
function renderCatch(
  env: CatchEnv,
  names: ContextNames,
  site: InlineSite | undefined,
): CausePlan | undefined {
  const { sourceCode, call, parsed } = env;
  const { joined, errors, usesFail } = settleStatements(env, names, site);
  if (site !== undefined) {
    return usesFail && !site.hasFail
      ? undefined
      : { kind: 'fix', range: rangeOf(site.statement), text: joined };
  }
  const indent = indentOf(sourceCode, call);
  const context = usesFail ? '{ use, fail }' : '{ use }';
  return {
    kind: 'fix',
    range: rangeOf(call),
    text: withOpName(
      `${emittedName(sourceCode, 'op')}${opSpec(errors, parsed.operand)}()(async (${context}) => {\n${joined}\n${indent}})`,
      env.opName,
    ),
  };
}

/**
 * Plans the settle body for `Effect.catchCause(op, (cause) => ...)` / `Effect.catchAllCause(...)`. The handler may only
 * use its parameter in `Cause.squash(cause)` and in a leading interrupt guard; other uses are a fallback. The body
 * replaces the returned `use(...)` of an op body when it can (calling the context members by the local names that
 * body binds, `{ use: step }` included), otherwise it is wrapped as an op that destructures `{ use, fail }` itself.
 */
export function planCatchCause(
  sourceCode: SourceCode,
  bindings: Bindings,
  call: NodeRecord,
  opName: string,
): CausePlan {
  const parsed = parseCatch(sourceCode, call);
  if (parsed === undefined) return FALLBACK;
  const guard = guardOf(
    (parsed.body['type'] === 'BlockStatement'
      ? (parsed.body['body'] as readonly NodeRecord[])
      : []
    )[0],
    parsed.cause,
    bindings,
  );
  const outcome = freshOutcome(sourceCode, call, parsed);
  const squash = squashEdits(parsed, guard, bindings, outcome);
  if (squash === undefined) return FALLBACK;
  const env: CatchEnv = { sourceCode, bindings, call, parsed, guard, outcome, squash, opName };
  const site = inlineSiteOf(call);
  const inline = site === undefined ? undefined : renderCatch(env, site.names, site);
  return inline ?? renderCatch(env, DEFAULT_NAMES, undefined) ?? FALLBACK;
}
