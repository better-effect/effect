import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { siteNameOf, withOpName } from '../../kit/op-naming.ts';
import { descendantsOf, enclosingFunction, identifierName, spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
/** Local names of imported plain deps factories (T-1187) to their dependency key (option `plainDepsImports`, T-1270). */
export type PlainDeps = ReadonlyMap<string, string>;

const NO_PLAIN_DEPS: PlainDeps = new Map();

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
function plainDepsEntry(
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

/** Options text of every migrated `wire` call: a failed build is memoised by the layers it replaces (SP-14). */
export const WIRE_OPTIONS = '{ retryFailedBuild: false }';

/** `Layer.*` members that merge layers into one. */
export const LAYER_MERGE_MEMBERS: ReadonlySet<string> = new Set([
  'mergeAll',
  'merge',
  'provide',
  'provideMerge',
]);

/** `Layer.*` members that build one service. */
export const LAYER_ENTRY_MEMBERS: ReadonlySet<string> = new Set(['succeed', 'sync', 'effect']);

/** Member of `Layer` called by `node`, or undefined. */
export function layerCallMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return undefined;
  }
  const callee = node['callee'];
  if (callee['type'] === 'CallExpression') {
    const head = layerCallMember(callee, bindings);
    const headArgs = callee['arguments'] as readonly unknown[];
    return head !== undefined && LAYER_ENTRY_MEMBERS.has(head) && headArgs.length === 1
      ? head
      : undefined;
  }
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

/**
 * Text of a zero-parameter, non-async, non-generator `function`/arrow with the return type `type` added, or undefined
 * when the node is anything else, already has a return type or returns neither a block nor an object literal (a call
 * or a name has a type of its own).
 */
function withReturnType(sourceCode: SourceCode, fn: NodeRecord, type: string): string | undefined {
  const body = fn['body'];
  const isArrow = fn['type'] === 'ArrowFunctionExpression';
  if (
    (!isArrow && fn['type'] !== 'FunctionExpression') ||
    fn['async'] === true ||
    fn['generator'] === true ||
    (fn['returnType'] !== null && fn['returnType'] !== undefined) ||
    (fn['params'] as readonly unknown[]).length !== 0 ||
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
  const callee = call['callee'];
  const curried = isRecord(callee) && callee['type'] === 'CallExpression';
  const args = curried
    ? [
        ...(callee['arguments'] as readonly NodeRecord[]),
        ...(call['arguments'] as readonly NodeRecord[]),
      ]
    : (call['arguments'] as readonly NodeRecord[]);
  const [service, value] = args;
  const name = identifierName(service);
  if (member === undefined || !LAYER_ENTRY_MEMBERS.has(member) || args.length !== 2) {
    return undefined;
  }
  if (curried && (call['arguments'] as readonly unknown[]).length !== 1) return undefined;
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

/** Spread items of a merge call; nested merges are flattened and entry layers become map entries. */
export function mergeItems(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): readonly string[] | undefined {
  const items: string[] = [];
  for (const arg of call['arguments'] as readonly NodeRecord[]) {
    if (arg['type'] === 'SpreadElement') return undefined;
    const member = layerCallMember(arg, bindings);
    if (member !== undefined && LAYER_MERGE_MEMBERS.has(member)) {
      const nested = mergeItems(sourceCode, arg, bindings, plain);
      if (nested === undefined) return undefined;
      items.push(...nested);
    } else if (member !== undefined && LAYER_ENTRY_MEMBERS.has(member)) {
      const entry = entryText(sourceCode, arg, bindings);
      if (entry === undefined) return undefined;
      items.push(entry);
    } else if (member !== undefined) {
      return undefined;
    } else {
      items.push(plainDepsEntry(sourceCode, arg, plain) ?? `...${sourceCode.getText(asNode(arg))}`);
    }
  }
  return items;
}

/** True when `call` is an argument of another `Layer.*` merge call (the outermost form reports). */
export function isInsideLayerMerge(call: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(call);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
  const member = layerCallMember(parent, bindings);
  return member !== undefined && LAYER_MERGE_MEMBERS.has(member);
}

/** The `Layer.provide|provideMerge|merge|mergeAll(x)` operand calls of a `.pipe` call, or undefined when an argument is anything else. */
function pipeOperands(call: NodeRecord, bindings: Bindings): readonly NodeRecord[] | undefined {
  const callee = call['callee'];
  if (
    !isRecord(callee) ||
    callee['type'] !== 'MemberExpression' ||
    callee['computed'] === true ||
    identifierName(callee['property']) !== 'pipe' ||
    !isRecord(callee['object'])
  ) {
    return undefined;
  }
  const args = call['arguments'] as readonly NodeRecord[];
  const operands = args.filter((arg) => {
    const member = layerCallMember(arg, bindings);
    const inner = arg['arguments'] as readonly NodeRecord[];
    return (
      member !== undefined &&
      LAYER_MERGE_MEMBERS.has(member) &&
      arg['type'] === 'CallExpression' &&
      isRecord(arg['callee']) &&
      arg['callee']['type'] === 'MemberExpression' &&
      inner.length === 1 &&
      inner[0]?.['type'] !== 'SpreadElement'
    );
  });
  return args.length > 0 && operands.length === args.length ? operands : undefined;
}

/**
 * Map items of `recv.pipe(Layer.provide(x), Layer.provideMerge(y), ...)`: the items of the receiver, then of each operand,
 * in order. Undefined when the call is not such a pipe or a part has no map form (for instance `Layer.scoped(...)`).
 */
export function pipeItems(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): readonly string[] | undefined {
  const operands = pipeOperands(call, bindings);
  const callee = call['callee'];
  const receiver = isRecord(callee) ? callee['object'] : undefined;
  if (operands === undefined || !isRecord(receiver)) return undefined;
  const text = layerValueText(sourceCode, receiver, bindings, plain);
  if (text === undefined) return undefined;
  const items: string[] = [];
  const converted = text !== sourceCode.getText(asNode(receiver));
  const inner = text.slice(2, -2).trim();
  if (!converted) items.push(`...${text}`);
  else if (inner !== '') items.push(inner);
  for (const operand of operands) {
    const operandItems = mergeItems(sourceCode, operand, bindings, plain);
    if (operandItems === undefined) return undefined;
    items.push(...operandItems);
  }
  return items;
}

/** The expressions that the rewrite of a layer pipe copies as they are (see `copiedParts`). */
export function pipeCopiedParts(call: NodeRecord, bindings: Bindings): readonly NodeRecord[] {
  const callee = call['callee'];
  const receiver = isRecord(callee) ? callee['object'] : undefined;
  const out: NodeRecord[] = [];
  if (isRecord(receiver)) {
    out.push(
      ...(layerCallMember(receiver, bindings) === undefined
        ? [receiver]
        : copiedParts(receiver, bindings)),
    );
  }
  for (const operand of pipeOperands(call, bindings) ?? [])
    out.push(...copiedParts(operand, bindings));
  return out;
}

/**
 * Where `node` sits in a `.pipe` call: `receiver` or `operand`, with that call and whether the whole pipe has a map
 * form (`items`); undefined when `node` is not directly the receiver or an argument of a `.pipe` call.
 */
export function pipeRole(
  sourceCode: SourceCode,
  node: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): { readonly call: NodeRecord; readonly items: readonly string[] | undefined } | undefined {
  const holder = parentOf(node);
  const asReceiver =
    holder?.['type'] === 'MemberExpression' && holder['object'] === node
      ? parentOf(holder)
      : undefined;
  const parent = asReceiver ?? holder;
  if (parent === undefined || parent['type'] !== 'CallExpression') return undefined;
  const callee = parent['callee'];
  const isPipe =
    isRecord(callee) &&
    callee['type'] === 'MemberExpression' &&
    callee['computed'] !== true &&
    identifierName(callee['property']) === 'pipe';
  if (!isPipe) return undefined;
  const direct =
    (asReceiver !== undefined && callee === holder) ||
    (asReceiver === undefined && (parent['arguments'] as readonly unknown[]).includes(node));
  return direct
    ? { call: parent, items: pipeItems(sourceCode, parent, bindings, plain) }
    : undefined;
}

/** True when `call` is the head `Layer.succeed(Tag)` of a curried entry call. */
export function isCurriedHead(call: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(call);
  return (
    parent !== undefined &&
    parent['type'] === 'CallExpression' &&
    parent['callee'] === call &&
    layerCallMember(parent, bindings) !== undefined
  );
}

/** True when `call` is the layer argument of `ManagedRuntime.make`, which then rewrites it as part of itself. */
export function isManagedRuntimeLayer(call: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(call);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
  const callee = parent['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return false;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'ManagedRuntime' && use.member === 'make';
}

/** Expression text standing for a layer argument: merges and entries become factory maps, anything else is kept. */
export function layerValueText(
  sourceCode: SourceCode,
  layer: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): string | undefined {
  const member = layerCallMember(layer, bindings);
  if (member === undefined) {
    const piped = pipeItems(sourceCode, layer, bindings, plain);
    if (piped !== undefined) return `{ ${piped.join(', ')} }`;
    const entry = plainDepsEntry(sourceCode, layer, plain);
    return entry === undefined ? sourceCode.getText(asNode(layer)) : `{ ${entry} }`;
  }
  if (LAYER_MERGE_MEMBERS.has(member)) {
    const items = mergeItems(sourceCode, layer, bindings, plain);
    return items === undefined ? undefined : `{ ${items.join(', ')} }`;
  }
  if (LAYER_ENTRY_MEMBERS.has(member)) {
    const entry = entryText(sourceCode, layer, bindings);
    return entry === undefined ? undefined : `{ ${entry} }`;
  }
  return undefined;
}

function isNonReference(node: NodeRecord, parent: NodeRecord): boolean {
  return (
    (parent['type'] === 'MemberExpression' &&
      parent['property'] === node &&
      parent['computed'] !== true) ||
    (parent['type'] === 'Property' &&
      parent['key'] === node &&
      parent['computed'] !== true &&
      parent['shorthand'] !== true)
  );
}

/**
 * Replacement for `const rt = ManagedRuntime.make(layer)` and the uses of `rt`: `wire(layer)` for the handle,
 * `rt.runPromise(x)` as the run of an op that provides the built deps (`unwrap(await ...)`, or `.then(unwrap)` when it
 * cannot be hoisted) and `rt.dispose()` as `rt[Symbol.asyncDispose]()`. Undefined when the runtime is used in another way.
 */
export function managedRuntimeFix(
  sourceCode: SourceCode,
  filename: string,
  make: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
): { readonly range: readonly [number, number]; readonly text: string } | undefined {
  const declarator = parentOf(make);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  const name = identifierName(declarator?.['id']);
  const makeArgs = make['arguments'] as readonly NodeRecord[];
  const layer = makeArgs[0];
  const layerText =
    layer === undefined || layer['type'] === 'SpreadElement' || makeArgs.length !== 1
      ? undefined
      : layerValueText(sourceCode, layer, bindings, plain);
  if (layerText === undefined) return undefined;
  const wireEdit: Edit = {
    range: rangeOf(make),
    text: `${WIRE_NAME}(${layerText}, ${WIRE_OPTIONS})`,
  };
  const direct = declarator?.['type'] === 'VariableDeclarator' && declarator['init'] === make;
  let program: NodeRecord | undefined = make;
  while (program !== undefined && program['type'] !== 'Program') program = parentOf(program);
  if (program === undefined) return undefined;
  if (!direct) {
    const holders = factoryConsumers(program, make);
    if (holders.length === 0) return { range: rangeOf(make), text: wireEdit.text };
    const edits: Edit[] = [wireEdit];
    const handled = new Set<string>();
    for (const holder of holders) {
      const holderName = identifierName(holder['id']);
      if (holderName === undefined || handled.has(holderName)) continue;
      handled.add(holderName);
      const own = new Set(
        holders.filter((h) => identifierName(h['id']) === holderName).map((h) => h['id']),
      );
      const used = runtimeUseEdits(sourceCode, filename, program, holderName, own);
      if (used !== undefined) edits.push(...used);
    }
    return spanningReplacement(sourceCode.text, edits);
  }
  if (
    declaration?.['type'] !== 'VariableDeclaration' ||
    (declaration['declarations'] as readonly unknown[]).length !== 1 ||
    name === undefined ||
    makeArgs.length !== 1 ||
    layer === undefined ||
    layer['type'] === 'SpreadElement'
  ) {
    return undefined;
  }
  const used = runtimeUseEdits(sourceCode, filename, program, name, new Set([declarator['id']]));
  if (used === undefined) return undefined;
  const edits: Edit[] = [wireEdit, ...used];
  return spanningReplacement(sourceCode.text, edits);
}

/**
 * Fix for `const rt = makeRuntime(...)` where `makeRuntime` is imported from a relative module (built by a migrated
 * file) and `rt` is used through `runPromise` and `dispose` only: those uses become the run of the wired deps and the
 * async dispose of the handle. Undefined for any other shape. `node` is the first `rt.runPromise(...)` call.
 */
export function importedRuntimeFix(
  sourceCode: SourceCode,
  filename: string,
  init: NodeRecord,
):
  | { readonly node: NodeRecord; readonly range: readonly [number, number]; readonly text: string }
  | undefined {
  const declarator = parentOf(init);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  const name = identifierName(declarator?.['id']);
  const factory = identifierName(init['callee']);
  let program: NodeRecord | undefined = init;
  while (program !== undefined && program['type'] !== 'Program') program = parentOf(program);
  if (
    program === undefined ||
    declarator?.['type'] !== 'VariableDeclarator' ||
    declarator['init'] !== init ||
    declaration?.['type'] !== 'VariableDeclaration' ||
    (declaration['declarations'] as readonly unknown[]).length !== 1 ||
    name === undefined ||
    factory === undefined
  ) {
    return undefined;
  }
  const relative = (program['body'] as readonly NodeRecord[]).some((statement) => {
    const source = statement['source'];
    return (
      statement['type'] === 'ImportDeclaration' &&
      isRecord(source) &&
      typeof source['value'] === 'string' &&
      source['value'].startsWith('.') &&
      (statement['specifiers'] as readonly NodeRecord[]).some(
        (specifier) => identifierName(specifier['local']) === factory,
      )
    );
  });
  if (!relative) return undefined;
  const methodCalls = (method: string): readonly NodeRecord[] =>
    descendantsOf(program).filter((node) => {
      const parent = parentOf(node);
      return (
        identifierName(node) === name &&
        parent?.['type'] === 'MemberExpression' &&
        parent['object'] === node &&
        identifierName(parent['property']) === method
      );
    });
  const first = methodCalls('runPromise')[0];
  const call = first === undefined ? undefined : parentOf(parentOf(first) ?? first);
  if (
    call === undefined ||
    call['type'] !== 'CallExpression' ||
    methodCalls('dispose').length === 0
  ) {
    return undefined;
  }
  const edits = runtimeUseEdits(sourceCode, filename, program, name, new Set([declarator['id']]));
  const spanned = edits === undefined ? undefined : spanningReplacement(sourceCode.text, edits);
  return spanned === undefined ? undefined : { node: call, ...spanned };
}

/** Declarators `const x = makeRuntime()` that call the function returning `make` (same-file evidence only). */
function factoryConsumers(program: NodeRecord, make: NodeRecord): readonly NodeRecord[] {
  const fn = enclosingFunction(make);
  if (fn === undefined) return [];
  const returned = fn['body'] === make || isSoleReturn(fn, make);
  if (!returned) return [];
  const holder = parentOf(fn);
  const fnName =
    fn['type'] === 'FunctionDeclaration'
      ? identifierName(fn['id'])
      : holder?.['type'] === 'VariableDeclarator' && holder['init'] === fn
        ? identifierName(holder['id'])
        : undefined;
  if (fnName === undefined) return [];
  return descendantsOf(program).filter((node) => {
    const init = node['init'];
    if (node['type'] !== 'VariableDeclarator' || !isRecord(init)) return false;
    const callee = init['callee'];
    const parent = parentOf(node);
    return (
      init['type'] === 'CallExpression' &&
      identifierName(callee) === fnName &&
      identifierName(node['id']) !== undefined &&
      parent?.['type'] === 'VariableDeclaration' &&
      (parent['declarations'] as readonly unknown[]).length === 1
    );
  });
}

function isSoleReturn(fn: NodeRecord, make: NodeRecord): boolean {
  const body = fn['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return false;
  const returns = descendantsOf(body).filter(
    (node) => node['type'] === 'ReturnStatement' && enclosingFunction(node) === fn,
  );
  return returns.length === 1 && returns[0]?.['argument'] === make;
}

/** Edits turning the uses of the runtime `name` (`runPromise`, `dispose`) into run and dispose of the wired deps; undefined when it is used in another way. */
function runtimeUseEdits(
  sourceCode: SourceCode,
  filename: string,
  program: NodeRecord,
  name: string,
  skip: ReadonlySet<unknown>,
): readonly Edit[] | undefined {
  const edits: Edit[] = [];
  for (const node of descendantsOf(program)) {
    if (identifierName(node) !== name || skip.has(node)) continue;
    const member = parentOf(node);
    if (member === undefined) return undefined;
    if (isNonReference(node, member)) continue;
    const call = parentOf(member);
    const args = call?.['arguments'];
    const method = identifierName(member['property']);
    if (
      member['type'] !== 'MemberExpression' ||
      member['object'] !== node ||
      member['computed'] === true ||
      call?.['type'] !== 'CallExpression' ||
      call['callee'] !== member ||
      !Array.isArray(args)
    ) {
      return undefined;
    }
    if (method === 'dispose' && args.length === 0) {
      edits.push({ range: rangeOf(member), text: `${name}[Symbol.asyncDispose]` });
      continue;
    }
    const operand: unknown = args[0];
    if (method !== 'runPromise' || args.length !== 1 || !isRecord(operand)) return undefined;
    const site = siteNameOf(filename, sourceCode.getLocFromIndex(rangeOf(call)[0]).line);
    const wrapper = withOpName(
      `op()(async ({ use }) => use(provide(${sourceCode.getText(asNode(operand))}, await use(${name}.deps))))`,
      site,
    );
    const runText = `run(${wrapper}, {})`;
    const parent = parentOf(call);
    edits.push(
      parent?.['type'] === 'AwaitExpression'
        ? { range: rangeOf(parent), text: `unwrap(await ${runText})` }
        : { range: rangeOf(call), text: `${runText}.then(unwrap)` },
    );
  }
  return edits;
}
