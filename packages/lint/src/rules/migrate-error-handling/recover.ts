import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { canIntroduceName } from '../../kit/names.ts';
import { scopeAt } from '../../kit/node-guards.ts';
import { withOpName } from '../../kit/op-naming.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export interface RecoverContext {
  readonly sourceCode: SourceCode;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
  readonly opNameFor: (call: NodeRecord, explicit?: string) => string;
}

export interface RecoverPlan {
  readonly failing: boolean;
  readonly text: string;
}

const IDENTIFIER = Object.freeze(/^[A-Za-z_$][\w$]*$/);

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

type FunctionNode = NodeRecord & {
  readonly type: 'ArrowFunctionExpression' | 'FunctionExpression';
};

export function isFunction(node: unknown): node is FunctionNode {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression')
  );
}

export function isMemberCallee(callee: unknown): callee is NodeRecord {
  return (
    isRecord(callee) && (callee['type'] === 'MemberExpression' || callee['type'] === 'Identifier')
  );
}

function effectArgs(
  call: unknown,
  member: string,
  bindings: Bindings,
): readonly NodeRecord[] | undefined {
  if (!isRecord(call) || call['type'] !== 'CallExpression' || !isMemberCallee(call['callee'])) {
    return undefined;
  }
  const used = resolveEffectMember(asNode(call['callee']), bindings);
  return used?.module === 'Effect' && used.member === member
    ? nodesOf(call['arguments'])
    : undefined;
}

function soleArg(args: readonly NodeRecord[] | undefined): NodeRecord | undefined {
  return args?.length === 1 ? args[0] : undefined;
}

function succeedEdit(body: NodeRecord, argument: NodeRecord, argText: string): Edit {
  const wrap = argument['type'] === 'ObjectExpression' || argument['type'] === 'SequenceExpression';
  return { range: rangeOf(body), text: wrap ? `(${argText})` : argText };
}

function keyName(key: unknown): string | undefined {
  if (!isRecord(key)) return undefined;
  if (key['type'] === 'Identifier') return String(key['name']);
  return key['type'] === 'Literal' &&
    typeof key['value'] === 'string' &&
    IDENTIFIER.test(key['value'])
    ? key['value']
    : undefined;
}

function handlerEdit(
  site: RecoverContext,
  value: unknown,
  failing: Edit[],
  name: string | undefined,
): Edit | undefined {
  if (!isFunction(value)) return undefined;
  const body = value['body'];
  if (!isRecord(body) || body['type'] === 'BlockStatement') return undefined;
  const text = site.sourceCode.text;
  const succeed = soleArg(effectArgs(body, 'succeed', site.bindings));
  if (succeed !== undefined) return succeedEdit(body, succeed, text.slice(...rangeOf(succeed)));
  const fail = soleArg(effectArgs(body, 'fail', site.bindings));
  const callee = fail?.['callee'];
  if (fail?.['type'] === 'NewExpression' && isRecord(callee)) {
    const klass = text.slice(...rangeOf(callee));
    failing.push({
      range: rangeOf(body),
      text: withOpName(
        `${emittedName(site.sourceCode, 'op')}<{ errors: ${klass} }>()(async ({ fail }) => fail(${text.slice(...rangeOf(fail))}))`,
        site.opNameFor(value, name),
      ),
    });
  }
  return undefined;
}

function handlerEdits(site: RecoverContext, handlers: unknown, failing: Edit[]): Edit[] {
  if (!isRecord(handlers) || handlers['type'] !== 'ObjectExpression') return [];
  const edits: Edit[] = [];
  for (const property of nodesOf(handlers['properties'])) {
    const edit =
      property['type'] === 'Property'
        ? handlerEdit(site, property['value'], failing, keyName(property['key']))
        : undefined;
    if (edit !== undefined) edits.push(edit);
  }
  return edits;
}

function splice(sourceCode: SourceCode, call: NodeRecord, edits: readonly Edit[]): string {
  const text = sourceCode.text;
  const [start, end] = rangeOf(call);
  let out = '';
  let position = start;
  for (const edit of [...edits].sort((left, right) => left.range[0] - right.range[0])) {
    out += text.slice(position, edit.range[0]) + edit.text;
    position = edit.range[1];
  }
  return out + text.slice(position, end);
}

function tagKey(sourceCode: SourceCode, tag: NodeRecord): string {
  const text = sourceCode.getText(asNode(tag));
  if (tag['type'] !== 'Literal' || typeof tag['value'] !== 'string') return `[${text}]`;
  return IDENTIFIER.test(tag['value']) ? tag['value'] : text;
}

function isValueHandler(site: RecoverContext, value: unknown): boolean {
  if (!isFunction(value)) return false;
  const body = value['body'];
  if (!isRecord(body) || body['type'] === 'BlockStatement') return false;
  return soleArg(effectArgs(body, 'succeed', site.bindings)) !== undefined;
}

export function freshErrorName(sourceCode: SourceCode, call: NodeRecord): string {
  const scope = scopeAt(sourceCode, call);
  let name = 'e';
  for (let counter = 2; scope !== null && !canIntroduceName(scope, name); counter += 1) {
    name = `e${String(counter)}`;
  }
  return name;
}

function callable(site: RecoverContext, handler: NodeRecord, argument: string): string {
  const text = site.sourceCode.getText(asNode(handler));
  if (handler['type'] === 'Identifier' || handler['type'] === 'MemberExpression') {
    return `${text}(${argument})`;
  }
  const params = handler['params'];
  return Array.isArray(params) && params.length === 0 ? `(${text})()` : `(${text})(${argument})`;
}

interface Entry {
  readonly names: readonly string[];
  readonly handler: NodeRecord;
}

function planOrElse(
  site: RecoverContext,
  call: NodeRecord,
  operand: NodeRecord,
  entries: readonly Entry[],
): RecoverPlan {
  const name = freshErrorName(site.sourceCode, call);
  const orElse = emittedName(site.sourceCode, 'orElse');
  const rethrow = withOpName(
    `${emittedName(site.sourceCode, 'op')}<{ errors: typeof ${name} }>()(async ({ fail }) => fail(${name}))`,
    site.opNameFor(call, 'rethrow'),
  );
  let chain = rethrow;
  for (const entry of [...entries].reverse()) {
    const test = entry.names.map((tag) => `${name}.name === ${tag}`).join(' || ');
    chain = `${test} ? ${callable(site, entry.handler, name)} : ${chain}`;
  }
  return {
    failing: true,
    text: `${orElse}(${site.sourceCode.getText(asNode(operand))}, (${name}) => ${chain})`,
  };
}

export function planCatchTag(
  site: RecoverContext,
  call: NodeRecord,
  args: readonly NodeRecord[],
): RecoverPlan | undefined {
  const [operand] = args;
  const handlerNode = args[args.length - 1];
  if (operand === undefined || args.length < 3 || handlerNode === undefined) return undefined;
  const tags = args.slice(1, -1);
  if (!isValueHandler(site, handlerNode)) {
    return planOrElse(site, call, operand, [
      { names: tags.map((tag) => site.sourceCode.getText(asNode(tag))), handler: handlerNode },
    ]);
  }
  const failing: Edit[] = [];
  const edit = handlerEdit(site, handlerNode, failing, keyName(tags[0]));
  const handler = splice(site.sourceCode, handlerNode, [
    ...(edit === undefined ? [] : [edit]),
    ...failing,
  ]);
  const keys = tags.map((tag) => tagKey(site.sourceCode, tag));
  return {
    failing: failing.length > 0,
    text: `${emittedName(site.sourceCode, 'recover')}(${site.sourceCode.getText(asNode(operand))}, { ${keys.map((key) => `${key}: ${handler}`).join(', ')} })`,
  };
}

function tagLiteral(sourceCode: SourceCode, key: unknown): string | undefined {
  if (!isRecord(key)) return undefined;
  if (key['type'] === 'Identifier') return `'${String(key['name'])}'`;
  return key['type'] === 'Literal' && typeof key['value'] === 'string'
    ? sourceCode.getText(asNode(key))
    : undefined;
}

function entryOf(sourceCode: SourceCode, property: NodeRecord): Entry | undefined {
  const value = property['value'];
  const plain =
    property['type'] === 'Property' && property['computed'] !== true && property['method'] !== true;
  const name = plain ? tagLiteral(sourceCode, property['key']) : undefined;
  return name === undefined || !isRecord(value) ? undefined : { names: [name], handler: value };
}

function entriesOf(site: RecoverContext, handlers: unknown): readonly Entry[] | undefined {
  if (!isRecord(handlers) || handlers['type'] !== 'ObjectExpression') return undefined;
  const entries = nodesOf(handlers['properties']).map((property) =>
    entryOf(site.sourceCode, property),
  );
  const found = entries.filter((entry): entry is Entry => entry !== undefined);
  return found.length === 0 || found.length !== entries.length ? undefined : found;
}

export function planCatchTags(
  site: RecoverContext,
  call: NodeRecord,
  args: readonly NodeRecord[],
  calleeRange: readonly [number, number],
): RecoverPlan | undefined {
  const [operand, handlers] = args;
  if (operand === undefined || args.length !== 2) return undefined;
  const entries = entriesOf(site, handlers);
  if (entries !== undefined && !entries.every((entry) => isValueHandler(site, entry.handler))) {
    return planOrElse(site, call, operand, entries);
  }
  const failing: Edit[] = [];
  const edits = [...handlerEdits(site, handlers, failing), ...failing];
  const swapCallee: Edit = {
    range: [calleeRange[0], calleeRange[1]],
    text: emittedName(site.sourceCode, 'recover'),
  };
  return {
    failing: failing.length > 0,
    text: splice(site.sourceCode, call, [swapCallee, ...edits]),
  };
}
