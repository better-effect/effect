import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

/** One text replacement. */
export interface ExitEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Node types whose direct child expression may be a comparison without parentheses. */
const COMPARE_SAFE: ReadonlySet<string> = new Set([
  'IfStatement',
  'WhileStatement',
  'LogicalExpression',
  'ConditionalExpression',
  'ExpressionStatement',
  'ReturnStatement',
  'VariableDeclarator',
  'CallExpression',
  'ArrowFunctionExpression',
  'AwaitExpression',
]);

/** Node types whose direct child expression may be a conditional chain without parentheses. */
const TERNARY_SAFE: ReadonlySet<string> = new Set([
  'ExpressionStatement',
  'ReturnStatement',
  'VariableDeclarator',
  'CallExpression',
  'ArrowFunctionExpression',
]);

function wrap(node: NodeRecord, text: string, safe: ReadonlySet<string>): string {
  const parent = parentOf(node);
  const bare = parent !== undefined && safe.has(String(parent['type']));
  return bare ? text : `(${text})`;
}

/** `text` (a conditional expression) parenthesised unless the parent of `node` takes it bare. */
export function wrapTernary(node: NodeRecord, text: string): string {
  return wrap(node, text, TERNARY_SAFE);
}

function memberOf(call: NodeRecord, bindings: Bindings): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use === undefined ? undefined : `${use.module}.${use.member}`;
}

function soleArgument(call: NodeRecord): NodeRecord | undefined {
  const args = call['arguments'];
  if (!Array.isArray(args) || args.length !== 1) return undefined;
  const first: unknown = args[0];
  return isRecord(first) ? first : undefined;
}

/** Result of reading the uses of an exit variable. */
export interface ExitUsage {
  /** Replacements for the uses that have a direct rewrite. */
  readonly edits: readonly ExitEdit[];
  /** Nodes of the uses that have no automatic rewrite (the value stays a result read by `kind` there). */
  readonly unrecognised: readonly NodeRecord[];
}

/** What one read of the exit variable gives: a rewrite, a use with no rewrite, or nothing (a plain value read). */
interface ExitRead {
  readonly edit?: ExitEdit;
  readonly unrecognised?: NodeRecord;
}

/** Comparison of `kind` with `'ok'` that each recognised `Exit` predicate becomes. */
const EXIT_PREDICATES: ReadonlyMap<string, string> = new Map([
  ['Exit.isFailure', '!=='],
  ['Exit.isSuccess', '==='],
]);

/** `Exit.isFailure(e)` / `Exit.isSuccess(e)` become a `kind` comparison; any other call taking `e` is unrecognised. */
function predicateRead(call: NodeRecord, name: string, bindings: Bindings): ExitRead {
  const compare = EXIT_PREDICATES.get(memberOf(call, bindings) ?? '');
  if (compare === undefined) return { unrecognised: call };
  return {
    edit: { range: rangeOf(call), text: wrap(call, `${name}.kind ${compare} 'ok'`, COMPARE_SAFE) },
  };
}

/** True for `e.<name>` (dot spelling) read on `identifier`. */
function isDotReadOf(parent: NodeRecord, identifier: NodeRecord): boolean {
  return (
    parent['type'] === 'MemberExpression' &&
    parent['object'] === identifier &&
    parent['computed'] !== true &&
    isRecord(parent['property'])
  );
}

/** True when `node` is `Cause.squash(<member>)`. */
function isSquashOf(
  node: NodeRecord | undefined,
  member: NodeRecord,
  bindings: Bindings,
): node is NodeRecord {
  return (
    node !== undefined &&
    node['type'] === 'CallExpression' &&
    soleArgument(node) === member &&
    memberOf(node, bindings) === 'Cause.squash'
  );
}

/** `e.value` stays, `Cause.squash(e.cause)` becomes a `kind` switch; any other member read is unrecognised. */
function memberRead(member: NodeRecord, name: string, bindings: Bindings): ExitRead {
  const property = member['property'];
  const key = isRecord(property) ? property['name'] : undefined;
  if (key === 'value') return {};
  const squash = parentOf(member);
  if (key !== 'cause' || !isSquashOf(squash, member, bindings)) return { unrecognised: member };
  const text = `${name}.kind === 'aborted' ? ${name}.reason : ${name}.kind === 'defect' ? ${name}.defect : ${name}.error`;
  return { edit: { range: rangeOf(squash), text: wrap(squash, text, TERNARY_SAFE) } };
}

/** Reads one use of the exit variable `name` at `identifier`. */
function readOf(identifier: NodeRecord, name: string, bindings: Bindings): ExitRead {
  const parent = parentOf(identifier);
  if (parent === undefined) return { unrecognised: identifier };
  if (parent['type'] === 'CallExpression' && soleArgument(parent) === identifier) {
    return predicateRead(parent, name, bindings);
  }
  if (isDotReadOf(parent, identifier)) return memberRead(parent, name, bindings);
  return { unrecognised: parent };
}

/** The variable an exit declarator binds, with its identifier and name. */
interface ExitVariable {
  readonly id: NodeRecord;
  readonly name: string;
  readonly variable: ReturnType<SourceCode['getDeclaredVariables']>[number];
}

/** The identifier, its name and its variable for a declarator that binds a plain identifier. */
function exitVariable(sourceCode: SourceCode, declarator: NodeRecord): ExitVariable | undefined {
  const id = declarator['id'];
  if (!isRecord(id) || id['type'] !== 'Identifier' || typeof id['name'] !== 'string') {
    return undefined;
  }
  const name = id['name'];
  const variable = sourceCode
    .getDeclaredVariables(declarator as unknown as DeclaredNode)
    .find((candidate) => candidate.name === name);
  return variable === undefined ? undefined : { id, name, variable };
}

/**
 * Reads every use of the exit variable declared by `declarator`: `Exit.isFailure(e)`, `Exit.isSuccess(e)`,
 * `e.value` and `Cause.squash(e.cause)` have a rewrite; any other use is returned as unrecognised.
 * Undefined when the declarator is not a plain identifier or has no variable.
 */
export function exitUsage(
  sourceCode: SourceCode,
  declarator: NodeRecord,
  bindings: Bindings,
): ExitUsage | undefined {
  const declared = exitVariable(sourceCode, declarator);
  if (declared === undefined) return undefined;
  const edits: ExitEdit[] = [];
  const unrecognised: NodeRecord[] = [];
  for (const reference of declared.variable.references) {
    const identifier = reference.identifier as unknown as NodeRecord;
    if (identifier === declared.id) continue;
    const read: ExitRead = reference.isWrite()
      ? { unrecognised: identifier }
      : readOf(identifier, declared.name, bindings);
    if (read.edit !== undefined) edits.push(read.edit);
    if (read.unrecognised !== undefined) unrecognised.push(read.unrecognised);
  }
  return { edits, unrecognised };
}

/** Declarator receiving `await <call>` (`const exit = await Effect.runPromiseExit(...)`), when the run has that shape. */
export function declaratorOfAwaitedRun(call: Node): NodeRecord | undefined {
  const record = call as unknown as NodeRecord;
  const awaited = parentOf(record);
  if (awaited === undefined || awaited['type'] !== 'AwaitExpression') return undefined;
  const declarator = parentOf(awaited);
  return declarator !== undefined && declarator['type'] === 'VariableDeclarator'
    ? declarator
    : undefined;
}
