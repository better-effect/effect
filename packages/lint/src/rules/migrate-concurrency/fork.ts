import { localNameOf } from '../../kit/core-ops.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { canIntroduceName } from '../../kit/names.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];
type ScopeArgument = Parameters<SourceCode['getScope']>[0];

/** Name of the scope parameter introduced by the rewrite. */
export const SCOPE_NAME = 's';

/** What the fork rewrite needs from the rule. */
export interface ForkEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  /** Fiber calls (`Fiber.join`, `Fiber.interrupt`, ...) that belong to a fork and are reported with it. */
  readonly consumed: WeakSet<object>;
}

/** One replacement of the source. */
export interface ForkEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

function isFunction(node: NodeRecord | undefined): node is NodeRecord {
  return node !== undefined && FUNCTION_TYPES.has(String(node['type']));
}

function enclosingFunction(from: NodeRecord): NodeRecord | undefined {
  let current = parentOf(from);
  while (current !== undefined && !isFunction(current)) current = parentOf(current);
  return current;
}

function memberOf(call: NodeRecord, bindings: Bindings): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use === undefined ? undefined : `${use.module}.${use.member}`;
}

function isUseCallee(callee: unknown, useName: string): boolean {
  return isRecord(callee) && callee['type'] === 'Identifier' && callee['name'] === useName;
}

function isSoleArgument(args: unknown, inner: NodeRecord): boolean {
  return Array.isArray(args) && args.length === 1 && args[0] === inner;
}

/** The `use(<arg>)` call that directly wraps `inner` (`inner` is its only argument), `use` being the local name its function binds. */
function useCallOf(inner: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(inner);
  if (parent === undefined || parent['type'] !== 'CallExpression') return undefined;
  const useName = localNameOf(enclosingFunction(inner), 'use');
  return isUseCallee(parent['callee'], useName) && isSoleArgument(parent['arguments'], inner)
    ? parent
    : undefined;
}

/** The `await use(<inner>)` expression around `inner`, if that is the exact shape. */
function awaitedUse(inner: NodeRecord): NodeRecord | undefined {
  const use = useCallOf(inner);
  const awaited = use === undefined ? undefined : parentOf(use);
  return awaited !== undefined &&
    awaited['type'] === 'AwaitExpression' &&
    awaited['argument'] === use
    ? awaited
    : undefined;
}

/** Statement shape that holds an awaited expression. */
interface Holder {
  readonly kind: 'bare' | 'declared' | 'returned';
  readonly statement: NodeRecord;
  readonly awaited: NodeRecord;
  /** Declarator of a `declared` holder. */
  readonly declarator?: NodeRecord;
}

function isSingleConstDeclaration(declaration: NodeRecord | undefined): declaration is NodeRecord {
  return (
    declaration !== undefined &&
    declaration['type'] === 'VariableDeclaration' &&
    declaration['kind'] === 'const' &&
    (declaration['declarations'] as readonly unknown[]).length === 1
  );
}

function holderOf(awaited: NodeRecord): Holder | undefined {
  const parent = parentOf(awaited);
  if (parent === undefined) return undefined;
  if (parent['type'] === 'ExpressionStatement') return { kind: 'bare', statement: parent, awaited };
  if (parent['type'] === 'ReturnStatement') return { kind: 'returned', statement: parent, awaited };
  const declaration = parentOf(parent);
  if (
    parent['type'] === 'VariableDeclarator' &&
    parent['init'] === awaited &&
    isSingleConstDeclaration(declaration)
  ) {
    return { kind: 'declared', statement: declaration, awaited, declarator: parent };
  }
  return undefined;
}

function indentOf(sourceCode: SourceCode, node: NodeRecord): string {
  const [start] = rangeOf(node);
  const text = sourceCode.text;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, start))?.[0] ?? '';
}

/** True when the statements hold a `return <value>` that is not inside a nested function. */
function returnsValue(nodes: readonly NodeRecord[]): boolean {
  const stack = [...nodes];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current['type'] === 'ReturnStatement' && current['argument'] !== null) return true;
    if (!isFunction(current)) stack.push(...childNodes(current));
  }
  return false;
}

function freshName(
  sourceCode: SourceCode,
  at: NodeRecord,
  base: string,
  claimed: Set<string>,
): string {
  const scope = sourceCode.getScope(asNode(at) as unknown as ScopeArgument);
  let name = base;
  for (let counter = 2; claimed.has(name) || !canIntroduceName(scope, name); counter += 1) {
    name = `${base}${String(counter)}`;
  }
  claimed.add(name);
  return name;
}

/** Rewrite of one fork: a single replacement of the fork statement through the end of its block. */
export type ForkPlan = ForkEdit;

/** Where a fork sits: its holder statement, the statements from there to the block end, and the enclosing function. */
interface ForkSite {
  readonly operand: NodeRecord;
  readonly holder: Holder;
  readonly statements: readonly NodeRecord[];
  readonly fn: NodeRecord;
}

/** The only argument of the fork call, unless the call has zero, several or a spread argument. */
function soleOperand(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'] as readonly NodeRecord[];
  const operand = args[0];
  return args.length === 1 && operand !== undefined && operand['type'] !== 'SpreadElement'
    ? operand
    : undefined;
}

function forkSite(call: NodeRecord): ForkSite | undefined {
  const operand = soleOperand(call);
  const awaited = awaitedUse(call);
  const holder = awaited === undefined ? undefined : holderOf(awaited);
  if (operand === undefined || holder === undefined || holder.kind === 'returned') {
    return undefined;
  }
  const block = parentOf(holder.statement);
  const fn = block === undefined ? undefined : parentOf(block);
  if (block === undefined || block['type'] !== 'BlockStatement' || !isFunction(fn)) {
    return undefined;
  }
  const statements = block['body'] as readonly NodeRecord[];
  return statements.includes(holder.statement) ? { operand, holder, statements, fn } : undefined;
}

/** Edits for one reference to the fiber variable; undefined when the use is unsupported. */
function referenceEdits(
  env: ForkEnv,
  reference: { readonly identifier: unknown; isWrite(): boolean },
  fn: NodeRecord,
): readonly ForkEdit[] | undefined {
  const identifier = reference.identifier as NodeRecord;
  const fiberCall = parentOf(identifier);
  const member = fiberCall === undefined ? undefined : memberOf(fiberCall, env.bindings);
  if (fiberCall !== undefined && member?.startsWith('Fiber.') === true) {
    env.consumed.add(fiberCall);
  }
  return fiberCall === undefined || reference.isWrite()
    ? undefined
    : fiberEdits(env, fiberCall, identifier, member, fn);
}

/** Name of the fiber variable of a `declared` holder, when its declarator is a plain identifier. */
function fiberIdOf(holder: Holder): NodeRecord | undefined {
  const id = holder.declarator?.['id'];
  return isRecord(id) && id['type'] === 'Identifier' && typeof id['name'] === 'string'
    ? id
    : undefined;
}

/** Edits for the fiber variable of a `declared` holder, or undefined when any use is unsupported. */
function declaredEdits(
  env: ForkEnv,
  site: ForkSite,
  spawn: string,
): readonly ForkEdit[] | undefined {
  const { holder, fn } = site;
  const id = fiberIdOf(holder);
  if (id === undefined) return undefined;
  const fiberName = String(id['name']);
  const edits: ForkEdit[] = [
    { range: rangeOf(holder.statement), text: `const ${fiberName} = ${spawn};` },
  ];
  const variable = env.sourceCode
    .getDeclaredVariables(holder.declarator as unknown as DeclaredNode)
    .find((candidate) => candidate.name === fiberName);
  if (variable === undefined) return undefined;
  let usable = true;
  for (const reference of variable.references) {
    if ((reference.identifier as unknown as NodeRecord) === id) continue;
    const edit = referenceEdits(env, reference, fn);
    if (edit === undefined) usable = false;
    else edits.push(...edit);
  }
  return usable ? edits : undefined;
}

/** Applies the edits to the fork statement through the end of its block; undefined when they overlap. */
function rewrittenBody(
  sourceCode: SourceCode,
  site: ForkSite,
  edits: readonly ForkEdit[],
): { readonly start: number; readonly end: number; readonly text: string } | undefined {
  const { holder, statements } = site;
  const start = rangeOf(holder.statement)[0];
  const lastStatement = statements[statements.length - 1] ?? holder.statement;
  const end = rangeOf(lastStatement)[1];
  const ordered = [...edits].sort((a, b) => a.range[0] - b.range[0]);
  let cursor = start;
  let body = indentOf(sourceCode, holder.statement);
  for (const edit of ordered) {
    if (edit.range[0] < cursor) return undefined;
    body += sourceCode.text.slice(cursor, edit.range[0]) + edit.text;
    cursor = edit.range[1];
  }
  body += sourceCode.text.slice(cursor, end);
  return { start, end, text: body };
}

/**
 * Plans the `scope` rewrite for `Effect.fork(x)` / `Effect.forkChild(x)` written `await use(...)` as a statement or
 * the initialiser of a `const`. The fiber may only be joined or interrupted by `await use(Fiber.join(f))` /
 * `await use(Fiber.interrupt(f))` statements of the same function; any other use makes the plan undefined
 * (reported as an escaping fiber). Every `Fiber` call that mentions the fiber is added to `env.consumed`.
 */
export function planFork(env: ForkEnv, call: NodeRecord): ForkPlan | undefined {
  const { sourceCode } = env;
  const site = forkSite(call);
  if (site === undefined) return undefined;
  const { holder, statements, operand } = site;
  const scopeName = freshName(sourceCode, call, SCOPE_NAME, new Set<string>());
  const spawn = `${scopeName}.spawn(${sourceCode.getText(asNode(operand))})`;
  const edits =
    holder.kind === 'declared'
      ? declaredEdits(env, site, spawn)
      : [{ range: rangeOf(holder.statement), text: `${spawn};` }];
  if (edits === undefined) return undefined;
  const body = rewrittenBody(sourceCode, site, edits);
  if (body === undefined) return undefined;
  const shifted = body.text
    .split('\n')
    .map((line) => (line === '' ? line : `  ${line}`))
    .join('\n');
  const closing = indentOf(sourceCode, holder.statement);
  const rest = statements.slice(statements.indexOf(holder.statement));
  const lead = returnsValue(rest) ? 'return await' : 'await';
  const useName = localNameOf(site.fn, 'use');
  return {
    range: [body.start, body.end],
    text: `${lead} ${useName}(${emittedName(sourceCode, 'scope')}(async (${scopeName}) => {\n${shifted}\n${closing}}, { onExit: 'abort' }));`,
  };
}

function isSupportedFiberUse(
  fiberCall: NodeRecord,
  identifier: NodeRecord,
  member: string | undefined,
  fn: NodeRecord,
): boolean {
  if (fiberCall['type'] !== 'CallExpression') return false;
  if (member !== 'Fiber.join' && member !== 'Fiber.interrupt') return false;
  const callArgs = fiberCall['arguments'] as readonly unknown[];
  return callArgs.length === 1 && callArgs[0] === identifier && enclosingFunction(fiberCall) === fn;
}

/** Edits for one use of the fiber variable, or undefined when the use is not a supported join or interrupt. */
function fiberEdits(
  env: ForkEnv,
  fiberCall: NodeRecord,
  identifier: NodeRecord,
  member: string | undefined,
  fn: NodeRecord,
): readonly ForkEdit[] | undefined {
  const { sourceCode } = env;
  if (!isSupportedFiberUse(fiberCall, identifier, member, fn)) return undefined;
  const awaited = awaitedUse(fiberCall);
  const holder = awaited === undefined ? undefined : holderOf(awaited);
  if (holder === undefined) return undefined;
  const name = String(identifier['name']);
  const indent = indentOf(sourceCode, holder.statement);
  if (member === 'Fiber.interrupt') {
    return holder.kind === 'bare'
      ? [
          {
            range: rangeOf(holder.statement),
            text: `${name}.abort();\n${indent}await ${name}.done;`,
          },
        ]
      : undefined;
  }
  // `unwrap` returns the value or throws the failure, the defect or the abort reason: Effect's join, kept at this edge.
  return [
    {
      range: rangeOf(holder.awaited),
      text: `${emittedName(sourceCode, 'unwrap')}(await ${name}.done)`,
    },
  ];
}

/** True when `node` is a fork call that the rule handles (`Effect.fork` or `Effect.forkChild`). */
export function isForkCall(call: NodeRecord, bindings: Bindings): boolean {
  const member = memberOf(call, bindings);
  return member === 'Effect.fork' || member === 'Effect.forkChild';
}
