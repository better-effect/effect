import type { SourceCode } from '@oxlint/plugins';
import { declaredNames, isEmitted, emittedName } from '../../kit/emitted-names.ts';
import { asNode, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calledEffectMember, soleArgument } from '../../kit/call-shapes.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { endsInLineComment } from '../../kit/replacement-comments.ts';
import { identifierNames, valueReadText } from './rename.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export type ReleaseResult =
  | { readonly kind: 'ok'; readonly text: string; readonly operand?: NodeRecord }
  | { readonly kind: 'exit' }
  | { readonly kind: 'unsupported' };

const UNSUPPORTED: ReleaseResult = Object.freeze({ kind: 'unsupported' });

function isPlainFunction(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression') &&
    node['async'] !== true &&
    node['generator'] !== true
  );
}

function isUndefinedThunk(node: unknown): boolean {
  if (!isPlainFunction(node) || nodesOf(node['params']).length > 0) return false;
  const body = node['body'];
  const inner = migratedOpThunk(body)?.['body'];
  return [body, inner].some(
    (value) => isRecord(value) && value['type'] === 'Identifier' && value['name'] === 'undefined',
  );
}

function isEffectIgnore(node: unknown, bindings: Bindings): boolean {
  if (!isRecord(node) || (node['type'] !== 'MemberExpression' && node['type'] !== 'Identifier')) {
    return false;
  }
  const used = resolveEffectMember(asNode(node), bindings);
  return used?.module === 'Effect' && used.member === 'ignore';
}

function isSyncOrPromise(node: unknown, bindings: Bindings): boolean {
  const member = calledEffectMember(node, bindings);
  return member === 'sync' || member === 'promise';
}

function swallowedOperand(body: NodeRecord, bindings: Bindings): NodeRecord | undefined {
  if (body['type'] !== 'CallExpression' || !isRecord(body['callee'])) return undefined;
  const operand = swallowCandidate(body, body['callee'], bindings);
  if (
    !isRecord(operand) ||
    operand['type'] !== 'CallExpression' ||
    isSyncOrPromise(operand, bindings) ||
    migratedOpThunk(operand) !== undefined
  ) {
    return undefined;
  }
  return operand;
}

function swallowCandidate(body: NodeRecord, callee: NodeRecord, bindings: Bindings): unknown {
  const args = nodesOf(body['arguments']);
  if (calledEffectMember(body, bindings) === 'ignore')
    return args.length === 1 ? args[0] : undefined;
  if (isPipeIgnore(callee, args, bindings)) return callee['object'];
  return isOrElseUndefined(callee, args) ? args[0] : undefined;
}

function isPipeIgnore(
  callee: NodeRecord,
  args: readonly NodeRecord[],
  bindings: Bindings,
): boolean {
  return (
    callee['type'] === 'MemberExpression' &&
    isRecord(callee['property']) &&
    callee['property']['name'] === 'pipe' &&
    args.length === 1 &&
    isEffectIgnore(args[0], bindings)
  );
}

function isOrElseUndefined(callee: NodeRecord, args: readonly NodeRecord[]): boolean {
  return (
    callee['type'] === 'Identifier' &&
    isEmitted(callee['name'], 'orElse') &&
    args.length === 2 &&
    isUndefinedThunk(args[1])
  );
}

export function migratedOpThunk(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const thunk = soleArgument(node);
  return isOpCallee(node['callee']) && thunk !== undefined && isAsyncThunk(thunk)
    ? thunk
    : undefined;
}

function isOpCallee(callee: unknown): boolean {
  if (!isRecord(callee) || callee['type'] !== 'CallExpression') return false;
  const inner = callee['callee'];
  return isRecord(inner) && inner['type'] === 'Identifier' && isEmitted(inner['name'], 'op');
}

function isAsyncThunk(thunk: NodeRecord): boolean {
  return (
    (thunk['type'] === 'ArrowFunctionExpression' || thunk['type'] === 'FunctionExpression') &&
    thunk['async'] === true &&
    thunk['generator'] !== true &&
    nodesOf(thunk['params']).length === 0
  );
}

export function releaseText(
  sourceCode: SourceCode,
  bindings: Bindings,
  release: NodeRecord | undefined,
  names: ReadonlySet<string>,
  context: ReleaseContext = {},
): ReleaseResult {
  if (!isPlainFunction(release)) return UNSUPPORTED;
  const params = nodesOf(release['params']);
  if (params.length > 1) return { kind: 'exit' };
  const body = release['body'];
  if (!isRecord(body)) return UNSUPPORTED;
  const { param, renames } = releaseParam(sourceCode, release, context.hidden);
  const reads: BodyReads = { names, renames };
  const migrated = migratedOpThunk(body);
  if (migrated !== undefined) return migratedRelease(sourceCode, migrated, reads, param);
  const swallowed = swallowedOperand(body, bindings);
  if (swallowed !== undefined) {
    return swallowedRelease(sourceCode, swallowed, reads, param, context.useName ?? 'use');
  }
  return plainRelease(sourceCode, bindings, body, reads, param);
}

export interface ReleaseContext {
  readonly useName?: string;
  readonly hidden?: string;
}

interface BodyReads {
  readonly names: ReadonlySet<string>;
  readonly renames: ReadonlyMap<string, string>;
}

function freshName(name: string, taken: ReadonlySet<string>): string {
  let counter = 2;
  while (taken.has(`${name}${String(counter)}`)) counter += 1;
  return `${name}${String(counter)}`;
}

function releaseParam(
  sourceCode: SourceCode,
  release: NodeRecord,
  hidden: string | undefined,
): { readonly param: string; readonly renames: ReadonlyMap<string, string> } {
  const first = nodesOf(release['params'])[0];
  if (first === undefined) return { param: '', renames: new Map() };
  const text = sourceCode.text.slice(...rangeOf(first));
  const name = first['type'] === 'Identifier' ? String(first['name']) : undefined;
  if (name === undefined || name !== hidden) return { param: text, renames: new Map() };
  const taken = new Set([...declaredNames(sourceCode), ...identifierNames(release)]);
  const fresh = freshName(name, taken);
  return { param: `${fresh}${text.slice(name.length)}`, renames: new Map([[name, fresh]]) };
}

function blockOf(statements: string): string {
  return `{ ${statements}${endsInLineComment(statements) ? '\n' : ''} }`;
}

function migratedRelease(
  sourceCode: SourceCode,
  thunk: NodeRecord,
  reads: BodyReads,
  param: string,
): ReleaseResult {
  const thunkBody = thunk['body'];
  if (!isRecord(thunkBody)) return UNSUPPORTED;
  const text = valueReadText(sourceCode, thunkBody, reads.names, reads.renames);
  if (text === undefined) return UNSUPPORTED;
  const statements = thunkBody['type'] === 'BlockStatement' ? text.slice(1, -1).trim() : `${text};`;
  return { kind: 'ok', text: `async (${param}) => ${blockOf(statements)}` };
}

function swallowedRelease(
  sourceCode: SourceCode,
  swallowed: NodeRecord,
  reads: BodyReads,
  param: string,
  useName: string,
): ReleaseResult {
  const operandText = valueReadText(sourceCode, swallowed, reads.names, reads.renames);
  return operandText === undefined
    ? UNSUPPORTED
    : {
        kind: 'ok',
        text: `async (${param}) => { void await ${useName}(${emittedName(sourceCode, 'settle')}(${emittedName(sourceCode, 'shield')}(${operandText}))); }`,
        operand: swallowed,
      };
}

function syncOrPromiseThunk(
  body: NodeRecord,
  bindings: Bindings,
):
  | { readonly member: 'sync' | 'promise'; readonly thunk: NodeRecord; readonly ignored: boolean }
  | undefined {
  const ignored = calledEffectMember(body, bindings) === 'ignore';
  const wrapper = ignored ? soleArgument(body) : body;
  const member = wrapper === undefined ? undefined : calledEffectMember(wrapper, bindings);
  const thunk = wrapper === undefined ? undefined : soleArgument(wrapper);
  if (member !== 'sync' && member !== 'promise') return undefined;
  if (!isPlainFunction(thunk) || nodesOf(thunk['params']).length > 0) {
    return undefined;
  }
  return { member, thunk, ignored };
}

function plainRelease(
  sourceCode: SourceCode,
  bindings: Bindings,
  body: NodeRecord,
  reads: BodyReads,
  param: string,
): ReleaseResult {
  const shape = syncOrPromiseThunk(body, bindings);
  if (shape === undefined) return UNSUPPORTED;
  const inner = shape.thunk['body'];
  if (!isRecord(inner)) return UNSUPPORTED;
  const text = valueReadText(sourceCode, inner, reads.names, reads.renames);
  if (text === undefined) return UNSUPPORTED;
  const isBlock = inner['type'] === 'BlockStatement';
  const isPromise = shape.member === 'promise';
  if (isPromise && isBlock) return UNSUPPORTED;
  const statements = isBlock ? text.slice(1, -1).trim() : `${isPromise ? 'await ' : ''}${text};`;
  const guarded = shape.ignored ? `try ${blockOf(statements)} catch {}` : statements;
  return { kind: 'ok', text: `${isPromise ? 'async ' : ''}(${param}) => ${blockOf(guarded)}` };
}
