import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { emittedName } from '../../kit/emitted-names.ts';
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

/** The interrupt guard: `if (Cause.hasInterruptsOnly(c)) return Effect.failCause(c);` (statement and the two calls). */
function guardOf(
  statement: NodeRecord | undefined,
  cause: string,
  bindings: Bindings,
): { readonly test: NodeRecord; readonly rethrow: NodeRecord } | undefined {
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
  const test = statement['test'];
  const rethrow = isRecord(returned) ? returned['argument'] : undefined;
  if (
    !isRecord(returned) ||
    returned['type'] !== 'ReturnStatement' ||
    !isRecord(test) ||
    !isRecord(rethrow) ||
    memberOf(test, bindings) !== 'Cause.hasInterruptsOnly' ||
    nameOf(soleArgument(test)) !== cause ||
    memberOf(rethrow, bindings) !== 'Effect.failCause' ||
    nameOf(soleArgument(rethrow)) !== cause
  ) {
    return undefined;
  }
  return { test, rethrow };
}

/** True when `fn` destructures `use` (and `fail` when needed) from its first parameter. */
function providesContext(fn: NodeRecord | undefined, needFail: boolean): boolean {
  const param = (fn?.['params'] as readonly NodeRecord[] | undefined)?.[0];
  if (param === undefined || param['type'] !== 'ObjectPattern') return false;
  const keys = new Set<string>();
  for (const property of param['properties'] as readonly NodeRecord[]) {
    const key = property['key'];
    if (property['type'] === 'Property' && isRecord(key) && typeof key['name'] === 'string') {
      keys.add(key['name']);
    }
  }
  return keys.has('use') && (!needFail || keys.has('fail'));
}

function enclosingFunction(from: NodeRecord): NodeRecord | undefined {
  let current = parentOf(from);
  while (current !== undefined && !FUNCTION_TYPES.has(String(current['type']))) {
    current = parentOf(current);
  }
  return current;
}

/**
 * Plans the settle body for `Effect.catchCause(op, (cause) => ...)` / `Effect.catchAllCause(...)`. The handler may only
 * use its parameter in `Cause.squash(cause)` and in a leading interrupt guard; other uses are a fallback. The body
 * replaces the returned `use(...)` of an op body when it can, otherwise it is wrapped as an op.
 */
export function planCatchCause(
  sourceCode: SourceCode,
  bindings: Bindings,
  call: NodeRecord,
  opName: string,
): CausePlan {
  const fallback: CausePlan = { kind: 'fallback' };
  const args = call['arguments'] as readonly NodeRecord[];
  const [operand, handler] = args;
  const params = handler?.['params'] as readonly NodeRecord[] | undefined;
  if (
    args.length !== 2 ||
    operand === undefined ||
    handler === undefined ||
    operand['type'] === 'SpreadElement' ||
    handler['type'] !== 'ArrowFunctionExpression' ||
    handler['async'] === true ||
    params?.length !== 1
  ) {
    return fallback;
  }
  const cause = nameOf(params[0]);
  const variable =
    cause === undefined
      ? undefined
      : sourceCode
          .getDeclaredVariables(handler as unknown as DeclaredNode)
          .find((candidate) => candidate.name === cause);
  const body = handler['body'];
  if (cause === undefined || variable === undefined || !isRecord(body)) return fallback;
  const block = body['type'] === 'BlockStatement';
  const statements = block ? (body['body'] as readonly NodeRecord[]) : [];
  const guard = block ? guardOf(statements[0], cause, bindings) : undefined;
  const hasGuard = guard !== undefined;

  const taken = new Set<string>();
  allIdentifierNames(handler, taken);
  allIdentifierNames(operand, taken);
  const scope = sourceCode.getScope(asNode(call) as unknown as ScopeArgument);
  let outcome = OUTCOME_BASE;
  for (let counter = 2; taken.has(outcome) || !canIntroduceName(scope, outcome); counter += 1) {
    outcome = `${OUTCOME_BASE}${String(counter)}`;
  }

  const edits: Edit[] = [];
  // After the settle checks only the kinds with a member are left; each squash reads all of them.
  const failureOrDefect = `${outcome}.kind === 'defect' ? ${outcome}.defect : ${outcome}.error`;
  const squashed = (node: NodeRecord): string =>
    wrapTernary(
      node,
      hasGuard
        ? failureOrDefect
        : `${outcome}.kind === 'aborted' ? ${outcome}.reason : ${failureOrDefect}`,
    );
  for (const reference of variable.references) {
    const identifier = reference.identifier as unknown as NodeRecord;
    if (identifier === params[0]) continue;
    const parent = parentOf(identifier);
    const member = parent === undefined ? undefined : memberOf(parent, bindings);
    if (parent !== undefined && member === 'Cause.squash' && soleArgument(parent) === identifier) {
      edits.push({ range: rangeOf(parent), text: squashed(parent) });
    } else if (
      guard === undefined ||
      (parent !== guard.test && parent !== guard.rethrow) ||
      (member !== 'Cause.hasInterruptsOnly' && member !== 'Effect.failCause')
    ) {
      return fallback;
    }
  }

  const errors: string[] = [];
  const returns: NodeRecord[] = [];
  if (block) {
    for (const statement of statements.slice(hasGuard ? 1 : 0)) {
      if (statement['type'] === 'ReturnStatement') returns.push(statement);
      for (const node of ownNodes(statement)) {
        if (node['type'] === 'ReturnStatement') returns.push(node);
      }
    }
  }
  const mapReturned = (value: NodeRecord): void => {
    const shape = memberOf(value, bindings);
    const wrapped = soleArgument(value);
    const [start, end] = rangeOf(value);
    if (shape === 'Effect.succeed' && wrapped !== undefined) {
      const [argStart, argEnd] = rangeOf(wrapped);
      edits.push({ range: [start, argStart], text: '' }, { range: [argEnd, end], text: '' });
    } else if (shape === 'Effect.fail' && wrapped !== undefined) {
      const callee = value['callee'];
      if (isRecord(callee)) edits.push({ range: rangeOf(callee), text: 'fail' });
      const klass = wrapped['type'] === 'NewExpression' ? entityPath(wrapped['callee']) : undefined;
      if (klass !== undefined && !errors.includes(klass)) errors.push(klass);
    } else {
      edits.push({ range: [start, start], text: 'await use(' }, { range: [end, end], text: ')' });
    }
  };
  for (const statement of returns) {
    const value = statement['argument'];
    if (isRecord(value)) mapReturned(value);
  }
  if (!block) mapReturned(body);

  const usesFail = errors.length > 0 || edits.some((edit) => edit.text === 'fail');
  const text = (node: NodeRecord): string => sourceCode.getText(asNode(node));
  const prelude = [
    `const ${outcome} = await use(${emittedName(sourceCode, 'settle')}(${text(operand)}));`,
    `if (${outcome}.kind === 'ok') return ${outcome}.value;`,
    ...(hasGuard ? [`if (${outcome}.kind === 'aborted') throw ${outcome}.reason;`] : []),
  ];
  const first = block ? statements[hasGuard ? 1 : 0] : undefined;
  const last = statements[statements.length - 1];
  const source = sourceCode.text;
  let bodyLines: string[];
  let sourceIndent = '';
  if (block) {
    if (first !== undefined && last !== undefined) {
      const [from] = rangeOf(first);
      const [, to] = rangeOf(last);
      sourceIndent = indentOf(sourceCode, first);
      bodyLines = applyEdits(source, from, to, edits).split('\n');
    } else bodyLines = [];
  } else {
    const [from, to] = rangeOf(body);
    bodyLines = [`return ${applyEdits(source, from, to, edits)};`];
  }

  const callParent = parentOf(call);
  const awaited = callParent === undefined ? undefined : parentOf(callParent);
  const returnStatement = awaited === undefined ? undefined : parentOf(awaited);
  const callee = callParent?.['callee'];
  const inlineTarget =
    callParent?.['type'] === 'CallExpression' &&
    isRecord(callee) &&
    nameOf(callee) === 'use' &&
    awaited?.['type'] === 'AwaitExpression' &&
    returnStatement?.['type'] === 'ReturnStatement' &&
    providesContext(enclosingFunction(call), usesFail)
      ? returnStatement
      : undefined;
  const inline = inlineTarget !== undefined;
  const indent = indentOf(sourceCode, inlineTarget ?? call);
  const bodyIndent = inline ? indent : `${indent}  `;
  const reindented = bodyLines.map((line, index) => {
    if (index === 0) return line;
    return line.startsWith(sourceIndent) ? `${bodyIndent}${line.slice(sourceIndent.length)}` : line;
  });
  const lines = [...prelude, ...(reindented.length === 0 ? [] : [reindented[0] ?? ''])]
    .map((line) => `${bodyIndent}${line}`)
    .concat(reindented.slice(1));
  const joined = inline ? lines.join('\n').slice(bodyIndent.length) : lines.join('\n');
  if (inlineTarget !== undefined) {
    return { kind: 'fix', range: rangeOf(inlineTarget), text: joined };
  }
  const operandQuery = queryOf(operand);
  const spec =
    errors.length === 0
      ? ''
      : `<{ errors: ${errors.join(' | ')}${operandQuery === undefined ? '' : `; deps: Deps<${operandQuery}>`} }>`;
  const context = usesFail ? '{ use, fail }' : '{ use }';
  return {
    kind: 'fix',
    range: rangeOf(call),
    text: withOpName(
      `${emittedName(sourceCode, 'op')}${spec}()(async (${context}) => {\n${joined}\n${indent}})`,
      opName,
    ),
  };
}
