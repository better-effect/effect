import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isHostNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { soleArgument } from '../../kit/call-shapes.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export interface ExitEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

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

export function wrapTernary(node: NodeRecord, text: string): string {
  return wrap(node, text, TERNARY_SAFE);
}

function memberOf(call: NodeRecord, bindings: Bindings): string | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use === undefined ? undefined : `${use.module}.${use.member}`;
}

export interface ExitUsage {
  readonly edits: readonly ExitEdit[];
  readonly unrecognised: readonly NodeRecord[];
}

interface ExitRead {
  readonly edit?: ExitEdit;
  readonly unrecognised?: NodeRecord;
}

const EXIT_PREDICATES: ReadonlyMap<string, string> = new Map([
  ['Exit.isFailure', '!=='],
  ['Exit.isSuccess', '==='],
]);

function predicateRead(call: NodeRecord, name: string, bindings: Bindings): ExitRead {
  const compare = EXIT_PREDICATES.get(memberOf(call, bindings) ?? '');
  if (compare === undefined) return { unrecognised: call };
  return {
    edit: { range: rangeOf(call), text: wrap(call, `${name}.kind ${compare} 'ok'`, COMPARE_SAFE) },
  };
}

function isDotReadOf(parent: NodeRecord, identifier: NodeRecord): boolean {
  return (
    parent['type'] === 'MemberExpression' &&
    parent['object'] === identifier &&
    parent['computed'] !== true &&
    isRecord(parent['property'])
  );
}

function isSquashOf(
  node: NodeRecord | undefined,
  member: NodeRecord,
  bindings: Bindings,
): node is NodeRecord {
  return (
    node?.['type'] === 'CallExpression' &&
    soleArgument(node) === member &&
    memberOf(node, bindings) === 'Cause.squash'
  );
}

function memberRead(member: NodeRecord, name: string, bindings: Bindings): ExitRead {
  const property = member['property'];
  const key = isRecord(property) ? property['name'] : undefined;
  if (key === 'value') return {};
  const squash = parentOf(member);
  if (key !== 'cause' || !isSquashOf(squash, member, bindings)) return { unrecognised: member };
  const text = `${name}.kind === 'aborted' ? ${name}.reason : ${name}.kind === 'defect' ? ${name}.defect : ${name}.error`;
  return { edit: { range: rangeOf(squash), text: wrap(squash, text, TERNARY_SAFE) } };
}

function readOf(identifier: NodeRecord, name: string, bindings: Bindings): ExitRead {
  const parent = parentOf(identifier);
  if (parent === undefined) return { unrecognised: identifier };
  if (parent['type'] === 'CallExpression' && soleArgument(parent) === identifier) {
    return predicateRead(parent, name, bindings);
  }
  if (isDotReadOf(parent, identifier)) return memberRead(parent, name, bindings);
  return { unrecognised: parent };
}

interface ExitVariable {
  readonly id: NodeRecord;
  readonly name: string;
  readonly variable: ReturnType<SourceCode['getDeclaredVariables']>[number];
}

function exitVariable(sourceCode: SourceCode, declarator: NodeRecord): ExitVariable | undefined {
  const id = declarator['id'];
  if (!isRecord(id) || id['type'] !== 'Identifier' || typeof id['name'] !== 'string') {
    return undefined;
  }
  const name = id['name'];
  const variable = declaredVariablesAt(sourceCode, declarator).find(
    (candidate) => candidate.name === name,
  );
  return variable === undefined ? undefined : { id, name, variable };
}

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
    if (!isHostNode(reference.identifier)) continue;
    const identifier = asRecord(reference.identifier);
    if (identifier === declared.id) continue;
    const read: ExitRead = reference.isWrite()
      ? { unrecognised: identifier }
      : readOf(identifier, declared.name, bindings);
    if (read.edit !== undefined) edits.push(read.edit);
    if (read.unrecognised !== undefined) unrecognised.push(read.unrecognised);
  }
  return { edits, unrecognised };
}

export function declaratorOfAwaitedRun(call: Node): NodeRecord | undefined {
  const record = asRecord(call);
  const awaited = parentOf(record);
  if (awaited?.['type'] !== 'AwaitExpression') return undefined;
  const declarator = parentOf(awaited);
  return declarator?.['type'] === 'VariableDeclarator' ? declarator : undefined;
}
