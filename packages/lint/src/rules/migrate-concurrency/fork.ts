import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { canIntroduceName } from '../../kit/names.ts';
import { kindCheckThrow } from '../../kit/outcome-text.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];
type ScopeArgument = Parameters<SourceCode['getScope']>[0];

/** Name of the scope parameter introduced by the rewrite. */
export const SCOPE_NAME = 's';
/** Base of the names given to the outcome of a joined child. */
export const JOINED_NAME = 'o';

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

/** The `use(<arg>)` call that directly wraps `inner` (`inner` is its only argument), if any. */
function useCallOf(inner: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(inner);
  const callee = parent?.['callee'];
  const args = parent?.['arguments'];
  return parent !== undefined &&
    parent['type'] === 'CallExpression' &&
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    callee['name'] === 'use' &&
    Array.isArray(args) &&
    args.length === 1 &&
    args[0] === inner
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

function holderOf(awaited: NodeRecord): Holder | undefined {
  const parent = parentOf(awaited);
  if (parent === undefined) return undefined;
  if (parent['type'] === 'ExpressionStatement') return { kind: 'bare', statement: parent, awaited };
  if (parent['type'] === 'ReturnStatement') return { kind: 'returned', statement: parent, awaited };
  const declaration = parentOf(parent);
  if (
    parent['type'] === 'VariableDeclarator' &&
    parent['init'] === awaited &&
    declaration !== undefined &&
    declaration['type'] === 'VariableDeclaration' &&
    declaration['kind'] === 'const' &&
    (declaration['declarations'] as readonly unknown[]).length === 1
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

/**
 * Plans the `scope` rewrite for `Effect.fork(x)` / `Effect.forkChild(x)` written `await use(...)` as a statement or
 * the initialiser of a `const`. The fiber may only be joined or interrupted by `await use(Fiber.join(f))` /
 * `await use(Fiber.interrupt(f))` statements of the same function; any other use makes the plan undefined
 * (reported as an escaping fiber). Every `Fiber` call that mentions the fiber is added to `env.consumed`.
 */
export function planFork(env: ForkEnv, call: NodeRecord): ForkPlan | undefined {
  const { sourceCode, bindings } = env;
  const args = call['arguments'] as readonly NodeRecord[];
  const operand = args[0];
  const awaited = awaitedUse(call);
  const holder = awaited === undefined ? undefined : holderOf(awaited);
  if (args.length !== 1 || operand === undefined || operand['type'] === 'SpreadElement') {
    return undefined;
  }
  if (holder === undefined) return undefined;
  const block = parentOf(holder.statement);
  const fn = block === undefined ? undefined : parentOf(block);
  if (
    block === undefined ||
    block['type'] !== 'BlockStatement' ||
    holder.kind === 'returned' ||
    !isFunction(fn)
  ) {
    return undefined;
  }
  const statements = block['body'] as readonly NodeRecord[];
  const first = statements.indexOf(holder.statement);
  if (first < 0) return undefined;
  const rest = statements.slice(first);

  const claimed = new Set<string>();
  const scopeName = freshName(sourceCode, call, SCOPE_NAME, claimed);
  const edits: ForkEdit[] = [];
  const spawn = `${scopeName}.spawn(${sourceCode.getText(asNode(operand))})`;
  let fiberName: string | undefined;
  let usable = true;

  if (holder.kind === 'declared') {
    const id = holder.declarator?.['id'];
    if (!isRecord(id) || id['type'] !== 'Identifier' || typeof id['name'] !== 'string') {
      return undefined;
    }
    fiberName = id['name'];
    edits.push({ range: rangeOf(holder.statement), text: `const ${fiberName} = ${spawn};` });
    const variable = sourceCode
      .getDeclaredVariables(holder.declarator as unknown as DeclaredNode)
      .find((candidate) => candidate.name === fiberName);
    if (variable === undefined) return undefined;
    for (const reference of variable.references) {
      const identifier = reference.identifier as unknown as NodeRecord;
      if (identifier === id) continue;
      const fiberCall = parentOf(identifier);
      const member = fiberCall === undefined ? undefined : memberOf(fiberCall, bindings);
      if (fiberCall !== undefined && member?.startsWith('Fiber.') === true) {
        env.consumed.add(fiberCall);
      }
      const edit =
        fiberCall === undefined || reference.isWrite()
          ? undefined
          : fiberEdits(env, fiberCall, identifier, member, fn, claimed);
      if (edit === undefined) usable = false;
      else edits.push(...edit);
    }
  } else {
    edits.push({ range: rangeOf(holder.statement), text: `${spawn};` });
  }
  if (!usable) return undefined;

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
  const shifted = body
    .split('\n')
    .map((line) => (line === '' ? line : `  ${line}`))
    .join('\n');
  const closing = indentOf(sourceCode, holder.statement);
  const lead = returnsValue(rest) ? 'return await' : 'await';
  return {
    range: [start, end],
    text: `${lead} use(scope(async (${scopeName}) => {\n${shifted}\n${closing}}, { onExit: 'abort' }));`,
  };
}

/** Edits for one use of the fiber variable, or undefined when the use is not a supported join or interrupt. */
function fiberEdits(
  env: ForkEnv,
  fiberCall: NodeRecord,
  identifier: NodeRecord,
  member: string | undefined,
  fn: NodeRecord,
  claimed: Set<string>,
): readonly ForkEdit[] | undefined {
  const { sourceCode } = env;
  const callArgs = fiberCall['arguments'] as readonly unknown[];
  if (
    fiberCall['type'] !== 'CallExpression' ||
    (member !== 'Fiber.join' && member !== 'Fiber.interrupt') ||
    callArgs.length !== 1 ||
    callArgs[0] !== identifier ||
    enclosingFunction(fiberCall) !== fn
  ) {
    return undefined;
  }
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
  const outcome = freshName(sourceCode, fiberCall, JOINED_NAME, claimed);
  const lines = `const ${outcome} = await ${name}.done;\n${indent}${kindCheckThrow(outcome)}`;
  if (holder.kind === 'bare') return [{ range: rangeOf(holder.statement), text: lines }];
  const [statementStart] = rangeOf(holder.statement);
  return [
    { range: [statementStart, statementStart], text: `${lines}\n${indent}` },
    { range: rangeOf(holder.awaited), text: `${outcome}.value` },
  ];
}

/** True when `node` is a fork call that the rule handles (`Effect.fork` or `Effect.forkChild`). */
export function isForkCall(call: NodeRecord, bindings: Bindings): boolean {
  const member = memberOf(call, bindings);
  return member === 'Effect.fork' || member === 'Effect.forkChild';
}
