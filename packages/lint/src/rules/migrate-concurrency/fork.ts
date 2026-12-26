import { enclosingFunction, isFunctionNode, localNameOf } from '../../kit/core-ops.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import type { SourceCode } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  isHostNode,
  isRecord,
  nodesOf,
  parentOf,
  pushChildNodes,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { canIntroduceName } from '../../kit/names.ts';
import { separateWords } from '../../kit/separate-words.ts';
import { indentBefore } from '../../kit/text.ts';
import { declaredVariablesAt, listOf, scopeAt } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export const SCOPE_NAME = 's';

export interface ForkEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;

  readonly consumed: WeakSet<object>;
}

export interface ForkEdit {
  readonly range: readonly [number, number];
  readonly text: string;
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

function useCallOf(inner: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(inner);
  if (parent?.['type'] !== 'CallExpression') return undefined;
  const useName = localNameOf(enclosingFunction(inner), 'use');
  return isUseCallee(parent['callee'], useName) && isSoleArgument(parent['arguments'], inner)
    ? parent
    : undefined;
}

function awaitedUse(inner: NodeRecord): NodeRecord | undefined {
  const use = useCallOf(inner);
  const awaited = use === undefined ? undefined : parentOf(use);
  return awaited?.['type'] === 'AwaitExpression' && awaited['argument'] === use
    ? awaited
    : undefined;
}

interface Holder {
  readonly kind: 'bare' | 'declared' | 'returned';
  readonly statement: NodeRecord;
  readonly awaited: NodeRecord;
  readonly declarator?: NodeRecord;
}

function isSingleConstDeclaration(declaration: NodeRecord | undefined): declaration is NodeRecord {
  return (
    declaration?.['type'] === 'VariableDeclaration' &&
    declaration['kind'] === 'const' &&
    listOf(declaration['declarations']).length === 1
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

function returnsValue(nodes: readonly NodeRecord[]): boolean {
  const stack = [...nodes];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current['type'] === 'ReturnStatement' && current['argument'] !== null) return true;
    if (!isFunctionNode(current)) pushChildNodes(stack, current);
  }
  return false;
}

function freshName(
  sourceCode: SourceCode,
  at: NodeRecord,
  base: string,
  claimed: Set<string>,
): string {
  const scope = scopeAt(sourceCode, at);
  let name = base;
  for (
    let counter = 2;
    claimed.has(name) || (scope !== null && !canIntroduceName(scope, name));
    counter += 1
  ) {
    name = `${base}${String(counter)}`;
  }
  claimed.add(name);
  return name;
}

export type ForkPlan = ForkEdit;

interface ForkSite {
  readonly operand: NodeRecord;
  readonly holder: Holder;
  readonly statements: readonly NodeRecord[];
  readonly fn: NodeRecord;
}

function soleOperand(call: NodeRecord): NodeRecord | undefined {
  const args = nodesOf(call['arguments']);
  const operand = args[0];
  return args.length === 1 && operand !== undefined && operand['type'] !== 'SpreadElement'
    ? operand
    : undefined;
}

function functionOfBlock(block: NodeRecord | undefined): NodeRecord | undefined {
  const fn = block?.['type'] === 'BlockStatement' ? parentOf(block) : undefined;
  return fn !== undefined && isFunctionNode(fn) ? fn : undefined;
}

function forkSite(call: NodeRecord): ForkSite | undefined {
  const operand = soleOperand(call);
  const awaited = awaitedUse(call);
  const holder = awaited === undefined ? undefined : holderOf(awaited);
  if (operand === undefined || holder === undefined || holder.kind === 'returned') {
    return undefined;
  }
  const block = parentOf(holder.statement);
  const fn = functionOfBlock(block);
  if (block === undefined || fn === undefined) return undefined;
  const statements = nodesOf(block['body']);
  return statements.includes(holder.statement) ? { operand, holder, statements, fn } : undefined;
}

function referenceEdits(
  env: ForkEnv,
  reference: { readonly identifier: unknown; isWrite: () => boolean },
  fn: NodeRecord,
): readonly ForkEdit[] | undefined {
  if (!isHostNode(reference.identifier)) return undefined;
  const identifier = asRecord(reference.identifier);
  const fiberCall = parentOf(identifier);
  const member = fiberCall === undefined ? undefined : memberOf(fiberCall, env.bindings);
  if (fiberCall !== undefined && member?.startsWith('Fiber.') === true) {
    env.consumed.add(fiberCall);
  }
  return fiberCall === undefined || reference.isWrite()
    ? undefined
    : fiberEdits(env, fiberCall, identifier, member, fn);
}

function fiberIDOf(holder: Holder): NodeRecord | undefined {
  const id = holder.declarator?.['id'];
  return isRecord(id) && id['type'] === 'Identifier' && typeof id['name'] === 'string'
    ? id
    : undefined;
}

function sameNode(left: object, right: object): boolean {
  return left === right;
}

function declaredEdits(
  env: ForkEnv,
  site: ForkSite,
  spawn: string,
): readonly ForkEdit[] | undefined {
  const { holder, fn } = site;
  const id = fiberIDOf(holder);
  if (id === undefined) return undefined;
  const fiberName = String(id['name']);
  const edits: ForkEdit[] = [
    { range: rangeOf(holder.statement), text: `const ${fiberName} = ${spawn};` },
  ];
  const variable = declaredVariablesAt(env.sourceCode, holder.declarator).find(
    (candidate) => candidate.name === fiberName,
  );
  if (variable === undefined) return undefined;
  let usable = true;
  for (const reference of variable.references) {
    if (sameNode(reference.identifier, id)) continue;
    const edit = referenceEdits(env, reference, fn);
    if (edit === undefined) usable = false;
    else edits.push(...edit);
  }
  return usable ? edits : undefined;
}

function rewrittenBody(
  sourceCode: SourceCode,
  site: ForkSite,
  edits: readonly ForkEdit[],
): { readonly start: number; readonly end: number; readonly text: string } | undefined {
  const { holder, statements } = site;
  const start = rangeOf(holder.statement)[0];
  const lastStatement = statements.at(-1) ?? holder.statement;
  const end = rangeOf(lastStatement)[1];
  const ordered = separateWords(sourceCode.text, edits).toSorted(
    (leftEdit, rightEdit) => leftEdit.range[0] - rightEdit.range[0],
  );
  let cursor = start;
  let body = indentBefore(sourceCode, holder.statement);
  for (const edit of ordered) {
    if (edit.range[0] < cursor) return undefined;
    body += sourceCode.text.slice(cursor, edit.range[0]) + edit.text;
    cursor = edit.range[1];
  }
  body += sourceCode.text.slice(cursor, end);
  return { start, end, text: body };
}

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
  const closing = indentBefore(sourceCode, holder.statement);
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
  const callArgs = listOf(fiberCall['arguments']);
  return callArgs.length === 1 && callArgs[0] === identifier && enclosingFunction(fiberCall) === fn;
}

function isInStatementList(statement: NodeRecord): boolean {
  const holderType = parentOf(statement)?.['type'];
  return holderType === 'BlockStatement' || holderType === 'SwitchCase';
}

function abortText(sourceCode: SourceCode, statement: NodeRecord, name: string): string {
  const indent = indentBefore(sourceCode, statement);
  if (isInStatementList(statement)) return `${name}.abort();\n${indent}await ${name}.done;`;
  const [start] = rangeOf(statement);
  const gap = /[a-z]/u.test(sourceCode.text.charAt(start - 1)) ? ' ' : '';
  const inner = `${indent}  `;
  return `${gap}{\n${inner}${name}.abort();\n${inner}await ${name}.done;\n${indent}}`;
}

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
  if (member === 'Fiber.interrupt') {
    return holder.kind === 'bare'
      ? [{ range: rangeOf(holder.statement), text: abortText(sourceCode, holder.statement, name) }]
      : undefined;
  }
  return [
    {
      range: rangeOf(holder.awaited),
      text: `${emittedName(sourceCode, 'unwrap')}(await ${name}.done)`,
    },
  ];
}

export function isForkCall(call: NodeRecord, bindings: Bindings): boolean {
  const member = memberOf(call, bindings);
  return member === 'Effect.fork' || member === 'Effect.forkChild';
}
