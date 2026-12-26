import type { SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, rangeOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { calleeOfCall } from '../../kit/call-shapes.ts';
import { listOf } from '../../kit/node-guards.ts';

export type Bindings = ReadonlyMap<string, EffectBinding>;
export type PlainDeps = ReadonlyMap<string, string>;

export const NO_PLAIN_DEPS: ReadonlyMap<string, string> = new Map();

export function plainDepsOf(entries: readonly string[]): PlainDeps {
  const out = new Map<string, string>();
  for (const entry of entries) {
    const [name, service, ...rest] = entry.split(':');
    if (
      name !== undefined &&
      name !== '' &&
      service !== undefined &&
      service !== '' &&
      rest.length === 0
    )
      out.set(name, depKey(service));
  }
  return out;
}

export function plainDepsEntry(
  sourceCode: SourceCode,
  item: NodeRecord,
  plain: PlainDeps,
): string | undefined {
  const named = item['type'] === 'CallExpression' ? item['callee'] : item;
  const name = identifierName(named);
  const key = name === undefined ? undefined : plain.get(name);
  return key === undefined ? undefined : `${key}: () => ${sourceCode.getText(asNode(item))}.${key}`;
}

export const WIRE_NAME = 'wire';

export const LAYER_MERGE_MEMBERS: ReadonlySet<string> = new Set([
  'mergeAll',
  'merge',
  'provide',
  'provideMerge',
]);

export const LAYER_ENTRY_MEMBERS: ReadonlySet<string> = new Set(['succeed', 'sync', 'effect']);

function curriedHeadMember(head: NodeRecord, bindings: Bindings): string | undefined {
  const member = layerCallMember(head, bindings);
  const headArgs = listOf(head['arguments']);
  return member !== undefined && LAYER_ENTRY_MEMBERS.has(member) && headArgs.length === 1
    ? member
    : undefined;
}

export function layerCallMember(node: unknown, bindings: Bindings): string | undefined {
  const callee = calleeOfCall(node);
  if (callee === undefined) return undefined;
  if (callee['type'] === 'CallExpression') return curriedHeadMember(callee, bindings);
  if (callee['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Layer' ? use.member : undefined;
}

export function entryFor(
  member: string,
  key: string,
  valueText: string,
  plain = false,
): string | undefined {
  const body = valueText.startsWith('{') ? `(${valueText})` : valueText;
  if (member === 'succeed') return plain ? `${key}: ${valueText}` : `${key}: () => ${body}`;
  if (member === 'sync') return `${key}: ${valueText}`;
  if (member === 'effect') return `${key}: () => ${body}`;
  return undefined;
}

function isPlainThunk(fn: NodeRecord): boolean {
  return (
    (fn['type'] === 'ArrowFunctionExpression' || fn['type'] === 'FunctionExpression') &&
    fn['async'] !== true &&
    fn['generator'] !== true &&
    (fn['returnType'] === null || fn['returnType'] === undefined) &&
    listOf(fn['params']).length === 0
  );
}

function typedSignature(
  sourceCode: SourceCode,
  fn: NodeRecord,
  body: NodeRecord,
  type: string,
): string | undefined {
  const after =
    fn['type'] === 'ArrowFunctionExpression'
      ? sourceCode.getTokenBefore(asNode(body), { filter: (token) => token.value === '=>' })
      : asNode(body);
  const close = after === null ? null : sourceCode.getTokenBefore(after);
  const next = close === null ? null : sourceCode.getTokenAfter(close, { includeComments: true });
  if (close === null || next === null) return undefined;
  const [start, end] = rangeOf(fn);
  const { text } = sourceCode;
  return `${text.slice(start, close.range[1])}: ${type} ${text.slice(next.range[0], end)}`;
}

function withReturnType(sourceCode: SourceCode, fn: NodeRecord, type: string): string | undefined {
  const body = fn['body'];
  if (
    !isPlainThunk(fn) ||
    !isRecord(body) ||
    (body['type'] !== 'BlockStatement' && body['type'] !== 'ObjectExpression')
  ) {
    return undefined;
  }
  return typedSignature(sourceCode, fn, body, type);
}

export function typedEntry(
  sourceCode: SourceCode,
  member: string,
  key: string,
  value: NodeRecord,
  serviceType: string,
  plain = false,
): string | undefined {
  const text = sourceCode.getText(asNode(value));
  if (!plain && member === 'succeed' && value['type'] === 'ObjectExpression') {
    return `${key}: (): ${serviceType} => (${text})`;
  }
  const typed =
    !plain && member === 'sync' ? withReturnType(sourceCode, value, serviceType) : undefined;
  return entryFor(member, key, typed ?? text, plain);
}

function entryArguments(call: NodeRecord): readonly NodeRecord[] {
  const callee = call['callee'];
  const own = nodesOf(call['arguments']);
  return isRecord(callee) && callee['type'] === 'CallExpression'
    ? [...nodesOf(callee['arguments']), ...own]
    : own;
}

function isCurriedCall(call: NodeRecord): boolean {
  const callee = call['callee'];
  return isRecord(callee) && callee['type'] === 'CallExpression';
}

function entryParts(
  call: NodeRecord,
  bindings: Bindings,
):
  | {
      readonly member: string;
      readonly key: string;
      readonly service: string;
      readonly value: NodeRecord;
    }
  | undefined {
  const member = layerCallMember(call, bindings);
  const args = entryArguments(call);
  const [service, value] = args;
  const name = identifierName(service);
  if (member === undefined || !LAYER_ENTRY_MEMBERS.has(member) || args.length !== 2) {
    return undefined;
  }
  if (isCurriedCall(call) && listOf(call['arguments']).length !== 1) return undefined;
  if (name === undefined || value === undefined || value['type'] === 'SpreadElement') {
    return undefined;
  }
  return { member, key: depKey(name), service: name, value };
}

export function entryText(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
  plain = false,
): string | undefined {
  const parts = entryParts(call, bindings);
  return parts === undefined
    ? undefined
    : typedEntry(sourceCode, parts.member, parts.key, parts.value, parts.service, plain);
}

export function copiedParts(call: NodeRecord, bindings: Bindings): readonly NodeRecord[] {
  const member = layerCallMember(call, bindings);
  if (member !== undefined && LAYER_ENTRY_MEMBERS.has(member)) {
    const parts = entryParts(call, bindings);
    return parts === undefined ? [] : [parts.value];
  }
  const out: NodeRecord[] = [];
  for (const arg of nodesOf(call['arguments'])) {
    const inner = layerCallMember(arg, bindings);
    if (inner === undefined) out.push(arg);
    else out.push(...copiedParts(arg, bindings));
  }
  return out;
}
