import type { SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { calleeOfCall } from '../../kit/call-shapes.ts';

export type Bindings = ReadonlyMap<string, EffectBinding>;
/** Local names of imported plain deps factories (T-1187) to their dependency key (option `plainDepsImports`, T-1270). */
export type PlainDeps = ReadonlyMap<string, string>;

export const NO_PLAIN_DEPS: ReadonlyMap<string, string> = new Map();

/**
 * Reads the `plainDepsImports` entries (`"<local name>:<Service>"`) into local name to dependency key; an entry without
 * a name or a service is ignored.
 */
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

/** Factory entry `key: () => E.key` for a merge item `E` that is a listed plain deps name or a call of one, else undefined. */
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

/** Name of the function that builds the dependency handle. */
export const WIRE_NAME = 'wire';

/** `Layer.*` members that merge layers into one. */
export const LAYER_MERGE_MEMBERS: ReadonlySet<string> = new Set([
  'mergeAll',
  'merge',
  'provide',
  'provideMerge',
]);

/** `Layer.*` members that build one service. */
export const LAYER_ENTRY_MEMBERS: ReadonlySet<string> = new Set(['succeed', 'sync', 'effect']);

/** Entry member of the curried head `Layer.succeed(Tag)`, or undefined. */
function curriedHeadMember(head: NodeRecord, bindings: Bindings): string | undefined {
  const member = layerCallMember(head, bindings);
  const headArgs = head['arguments'] as readonly unknown[];
  return member !== undefined && LAYER_ENTRY_MEMBERS.has(member) && headArgs.length === 1
    ? member
    : undefined;
}

/** Member of `Layer` called by `node`, or undefined. */
export function layerCallMember(node: unknown, bindings: Bindings): string | undefined {
  const callee = calleeOfCall(node);
  if (callee === undefined) return undefined;
  if (callee['type'] === 'CallExpression') return curriedHeadMember(callee, bindings);
  if (callee['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Layer' ? use.member : undefined;
}

/** Factory map entry (`key: factory`) for the layer constructor `member` and its value, or undefined for another member. */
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

/** True for a zero-parameter, non-async, non-generator `function`/arrow that has no return type yet. */
function isPlainThunk(fn: NodeRecord): boolean {
  return (
    (fn['type'] === 'ArrowFunctionExpression' || fn['type'] === 'FunctionExpression') &&
    fn['async'] !== true &&
    fn['generator'] !== true &&
    (fn['returnType'] === null || fn['returnType'] === undefined) &&
    (fn['params'] as readonly unknown[]).length === 0
  );
}

/**
 * Text of a zero-parameter, non-async, non-generator `function`/arrow with the return type `type` added, or undefined
 * when the node is anything else, already has a return type or returns neither a block nor an object literal (a call
 * or a name has a type of its own).
 */
function withReturnType(sourceCode: SourceCode, fn: NodeRecord, type: string): string | undefined {
  const body = fn['body'];
  const isArrow = fn['type'] === 'ArrowFunctionExpression';
  if (
    !isPlainThunk(fn) ||
    !isRecord(body) ||
    (body['type'] !== 'BlockStatement' && body['type'] !== 'ObjectExpression')
  ) {
    return undefined;
  }
  const [start, end] = rangeOf(fn);
  const bodyStart = rangeOf(body)[0];
  const head = sourceCode.text.slice(start, bodyStart);
  const cut = isArrow ? head.lastIndexOf('=>') : head.length;
  if (cut < 0) return undefined;
  const typed = `${head.slice(0, cut).trimEnd()}: ${type} `;
  return `${typed}${sourceCode.text.slice(start + cut, end)}`;
}

/**
 * Factory map entry for a layer entry call whose factory returns `serviceType` (T-1331): the return type gives the
 * members of an object literal (`succeed`) or of a thunk (`sync`) their parameter types, as `Layer.succeed(Tag, ...)`
 * did. Any other value (an identifier, a call, an effect) is not annotated and gives the plain entry of `entryFor`.
 */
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

/** Arguments of an entry layer call, the curried head's ones first. */
function entryArguments(call: NodeRecord): readonly NodeRecord[] {
  const callee = call['callee'];
  const own = call['arguments'] as readonly NodeRecord[];
  return isRecord(callee) && callee['type'] === 'CallExpression'
    ? [...(callee['arguments'] as readonly NodeRecord[]), ...own]
    : own;
}

/** True when `call` is `Layer.succeed(Tag)(value)`, a call whose callee is itself a call. */
function isCurriedCall(call: NodeRecord): boolean {
  const callee = call['callee'];
  return isRecord(callee) && callee['type'] === 'CallExpression';
}

/** The service identifier and value node of a two-argument entry layer call, or undefined. */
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
  if (isCurriedCall(call) && (call['arguments'] as readonly unknown[]).length !== 1)
    return undefined;
  if (name === undefined || value === undefined || value['type'] === 'SpreadElement') {
    return undefined;
  }
  return { member, key: depKey(name), service: name, value };
}

/** Factory map entry (`key: factory`) for `Layer.succeed|sync|effect(Service, value)`, or undefined. */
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

/**
 * The expressions a layer rewrite copies as they are: the value of an entry layer and every argument of a merge that
 * is not itself a layer call. Used to wait for inner rules (inner-first ownership).
 */
export function copiedParts(call: NodeRecord, bindings: Bindings): readonly NodeRecord[] {
  const member = layerCallMember(call, bindings);
  if (member !== undefined && LAYER_ENTRY_MEMBERS.has(member)) {
    const parts = entryParts(call, bindings);
    return parts === undefined ? [] : [parts.value];
  }
  const out: NodeRecord[] = [];
  for (const arg of call['arguments'] as readonly NodeRecord[]) {
    const inner = layerCallMember(arg, bindings);
    if (inner === undefined) out.push(arg);
    else out.push(...copiedParts(arg, bindings));
  }
  return out;
}
