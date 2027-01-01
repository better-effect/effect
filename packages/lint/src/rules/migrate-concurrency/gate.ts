import { asNode, enclosing, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { contextAccessOf, coreNames, isFunctionNode, opBodyAt } from '../../kit/core-ops.ts';
import { declaredVariablesAt, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { isEmitted } from '../../kit/emitted-names.ts';
import { lineEnding, sourceFor, styleForMaker } from '../migrate-imports/support.ts';
import { gateImport, initialState, isLatchMaker, makerOwnsCall } from './gate-bindings.ts';
import type { GateEnv } from './gate-bindings.ts';

export interface GateEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export type GatePlan =
  | { readonly kind: 'auto'; readonly name: string; readonly edits: readonly GateEdit[] }
  | { readonly kind: 'pending'; readonly name: string }
  | { readonly kind: 'pending-import'; readonly name: string; readonly local: string }
  | { readonly kind: 'manual'; readonly name: string; readonly reason: string };

type Bindings = ReadonlyMap<string, EffectBinding>;

const METHOD_TEXT: Readonly<Record<string, string>> = Object.freeze({
  open: 'open',
  openUnsafe: 'open',
  unsafeOpen: 'open',
  close: 'close',
  closeUnsafe: 'close',
  unsafeClose: 'close',
});
const LATCH_READ_NAMES: ReadonlySet<string> = new Set([
  'open',
  'openUnsafe',
  'unsafeOpen',
  'close',
  'closeUnsafe',
  'unsafeClose',
  'release',
  'await',
  'isOpen',
]);
const MAKER_VALUE_WRAPPERS: ReadonlySet<string> = new Set([
  'TSAsExpression',
  'TSTypeAssertion',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'ConditionalExpression',
  'LogicalExpression',
  'SequenceExpression',
]);

function nameOf(node: NodeRecord): string {
  if (node['type'] === 'Identifier' && typeof node['name'] === 'string') return node['name'];
  if (node['type'] === 'ThisExpression') return 'this';
  if (node['type'] === 'MemberExpression') {
    const object = node['object'];
    const property = node['property'];
    if (isRecord(object) && isRecord(property)) {
      const base = nameOf(object);
      const key = typeof property['name'] === 'string' ? property['name'] : undefined;
      if (base !== '' && key !== undefined) return `${base}.${key}`;
    }
  }
  return '';
}

function callMember(
  call: NodeRecord,
  bindings: Bindings,
): { module: string; member: string } | undefined {
  return resolveCalleeMember(call['callee'], bindings);
}

function resolveCalleeMember(
  callee: unknown,
  bindings: Bindings,
): { module: string; member: string } | undefined {
  if (!isRecord(callee)) return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function variableOf(env: GateEnv, declaration: NodeRecord, name: string) {
  return (
    declaredVariablesAt(env.sourceCode, declaration).find((candidate) => candidate.name === name) ??
    visibleVariable(scopeAt(env.sourceCode, declaration), name)
  );
}

function variableHolder(value: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(value);
  return parent?.['type'] === 'VariableDeclarator' && sameNode(parent['init'], value)
    ? parent
    : undefined;
}

function awaitedHolder(call: NodeRecord): NodeRecord | undefined {
  const use = parentOf(call);
  if (use?.['type'] !== 'CallExpression') return undefined;
  const args = nodesOf(use['arguments']);
  if (args.length !== 1 || !sameNode(args[0], call)) return undefined;
  const awaited = parentOf(use);
  return awaited?.['type'] === 'AwaitExpression' && sameNode(awaited['argument'], use)
    ? variableHolder(awaited)
    : undefined;
}

function sameNode(left: unknown, right: NodeRecord): boolean {
  return left === right || (isRecord(left) && sameRange(left, right));
}

function holderOf(call: NodeRecord): NodeRecord | undefined {
  return variableHolder(call) ?? awaitedHolder(call);
}

function awaitedUseOf(
  env: GateEnv,
  node: NodeRecord,
):
  | {
      readonly range: readonly [number, number];
      readonly body: NodeRecord;
      readonly local: string;
      readonly awaited: NodeRecord;
    }
  | undefined {
  const call = parentOf(node);
  if (call?.['type'] !== 'CallExpression') return undefined;
  if (!isSoleAwaitedArgument(node, call)) return undefined;
  const names = coreNames(env.sourceCode.ast);
  const body = opBodyFor(env, call, names);
  if (body === undefined) return undefined;
  const access = validUseParameter(env, body, call);
  if (access === undefined) return undefined;
  const awaited = parentOf(call);
  if (awaited?.['type'] !== 'AwaitExpression') return undefined;
  return { range: rangeOf(awaited), body, local: access, awaited };
}

function opBodyFor(env: GateEnv, call: NodeRecord, names: ReturnType<typeof coreNames>) {
  const imported = opBodyAt(call, names);
  if (imported !== undefined) return imported;
  return generatedOpBodyAt(env, call);
}

function generatedOpBodyAt(env: GateEnv, node: NodeRecord): NodeRecord | undefined {
  return enclosing(
    node,
    (ancestor) => isFunctionNode(ancestor) && isGeneratedOpBody(env, ancestor),
  );
}

function isGeneratedOpBody(env: GateEnv, body: NodeRecord): boolean {
  const call = parentOf(body);
  if (call?.['type'] !== 'CallExpression' || !sameNode(nodesOf(call['arguments'])[0], body))
    return false;
  return isGeneratedOpFactory(env, call['callee']);
}

function isGeneratedOpFactory(env: GateEnv, factory: unknown): boolean {
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return false;
  const callee = factory['callee'];
  return (
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    typeof callee['name'] === 'string' &&
    isEmitted(callee['name'], 'op') &&
    visibleVariable(scopeAt(env.sourceCode, callee), callee['name']) === undefined
  );
}

type AwaitedUse = NonNullable<ReturnType<typeof awaitedUseOf>>;

function isSoleAwaitedArgument(node: NodeRecord, call: NodeRecord): boolean {
  const args = nodesOf(call['arguments']);
  const awaited = parentOf(call);
  return (
    args.length === 1 &&
    sameNode(args[0], node) &&
    awaited?.['type'] === 'AwaitExpression' &&
    sameNode(awaited['argument'], call)
  );
}

function validUseParameter(env: GateEnv, body: NodeRecord, call: NodeRecord): string | undefined {
  const access = contextAccessOf(body, 'use');
  const callee = call['callee'];
  if (
    access?.kind !== 'destructured' ||
    !isRecord(callee) ||
    !isBindingIdentifier(callee) ||
    callee['name'] !== access.name
  ) {
    return undefined;
  }
  const variable = visibleVariable(scopeAt(env.sourceCode, callee), access.name);
  const parameterId = useParameterId(body, access.name);
  if (
    variable === undefined ||
    !variable.defs.some((definition) => definition.type === 'Parameter') ||
    !isUseParameter(variable.identifiers, parameterId) ||
    hasUseWrite(variable.references, parameterId)
  ) {
    return undefined;
  }
  return access.name;
}

function isUseParameter(
  identifiers: readonly unknown[],
  parameter: NodeRecord | undefined,
): boolean {
  return (
    parameter !== undefined && identifiers.some((identifier) => sameRange(identifier, parameter))
  );
}

function useParameterId(body: NodeRecord, name: string): NodeRecord | undefined {
  const parameter = nodesOf(body['params'])[0];
  if (!isRecord(parameter) || parameter['type'] !== 'ObjectPattern') return undefined;
  for (const property of nodesOf(parameter['properties'])) {
    if (property['type'] !== 'Property' || !isRecord(property['key'])) continue;
    const value = property['value'];
    if (
      property['key']['name'] === 'use' &&
      isRecord(value) &&
      isBindingIdentifier(value) &&
      value['name'] === name
    ) {
      return value;
    }
  }
  return undefined;
}

function isBindingIdentifier(node: NodeRecord): boolean {
  return node['type'] === 'Identifier' || node['type'] === 'BindingIdentifier';
}

function hasUseWrite(
  references: readonly { readonly identifier: unknown; isWrite: () => boolean }[],
  parameter: NodeRecord | undefined,
): boolean {
  return references.some(
    (reference) =>
      reference.isWrite() &&
      (parameter === undefined || !sameRange(reference.identifier, parameter)),
  );
}

function signalEdit(
  env: GateEnv,
  body: NodeRecord,
): { readonly name: string; readonly edit?: GateEdit; readonly reason?: string } {
  const param = nodesOf(body['params'])[0];
  if (!isRecord(param) || param['type'] !== 'ObjectPattern' || isRecord(param['typeAnnotation'])) {
    return { name: '', reason: 'the context at its wait has a type' };
  }
  const existing = existingSignal(param);
  if (existing !== undefined) return existing;
  if (restIsRead(env, param))
    return { name: '', reason: 'the rest of the context at its wait is read' };
  return addedSignal(env, body, param);
}

function existingSignal(
  param: NodeRecord,
): { readonly name: string; readonly reason?: string } | undefined {
  for (const property of nodesOf(param['properties'])) {
    if (
      property['type'] !== 'Property' ||
      !isRecord(property['key']) ||
      property['key']['name'] !== 'signal'
    ) {
      continue;
    }
    const value = property['value'];
    if (isRecord(value) && value['type'] === 'AssignmentPattern') {
      return { name: '', reason: '`signal` is not the signal of the op at its wait' };
    }
    const local =
      isRecord(value) && value['type'] === 'Identifier' && typeof value['name'] === 'string'
        ? value['name']
        : 'signal';
    return { name: local };
  }
  return undefined;
}

function restIsRead(env: GateEnv, param: NodeRecord): boolean {
  const rest = nodesOf(param['properties']).find((property) => property['type'] === 'RestElement');
  if (rest === undefined || !isRecord(rest['argument'])) return false;
  const argumentName = rest['argument']['name'];
  if (typeof argumentName !== 'string') return false;
  const variable =
    visibleVariable(scopeAt(env.sourceCode, rest['argument']), argumentName) ??
    declaredVariablesAt(env.sourceCode, param).find((candidate) => candidate.name === argumentName);
  return variable?.references.some((reference) => !reference.isWrite()) ?? false;
}

function addedSignal(
  env: GateEnv,
  body: NodeRecord,
  param: NodeRecord,
): { readonly name: string; readonly edit?: GateEdit; readonly reason?: string } {
  const scope = scopeAt(env.sourceCode, body);
  const hasFreeSignal =
    scope?.through.some((reference) => reference.identifier.name === 'signal') ?? false;
  const bodyText = env.sourceCode.getText(asNode(body));
  if (/\b(?:const|let|var)\s+signal\b/u.test(bodyText)) {
    return { name: '', reason: '`signal` is not the signal of the op at its wait' };
  }
  const local = hasFreeSignal ? 'gateSignal' : 'signal';
  const properties = nodesOf(param['properties']);
  const rest = properties.find((property) => property['type'] === 'RestElement');
  const rawPoint = rest === undefined ? rangeOf(param)[1] - 1 : rangeOf(rest)[0];
  const start = rangeOf(param)[0];
  const point = signalInsertionPoint(env, start, rawPoint);
  const before = env.sourceCode.text.slice(start, point).trimEnd();
  const separator = signalSeparator(before);
  const suffix = rest === undefined ? '' : ',';
  const text = `${separator}signal${local === 'signal' ? '' : `: ${local}`}${suffix}`;
  return { name: local, edit: { range: [point, point], text } };
}

function signalInsertionPoint(env: GateEnv, start: number, rawPoint: number): number {
  const source = env.sourceCode.text;
  const trailingLineComment = env.sourceCode
    .getAllComments()
    .find(
      (comment) =>
        comment.type === 'Line' &&
        comment.range[0] >= start &&
        comment.range[1] <= rawPoint &&
        /^\s*$/u.test(source.slice(comment.range[1], rawPoint)),
    );
  if (trailingLineComment === undefined) {
    return start + source.slice(start, rawPoint).trimEnd().length;
  }
  let point = trailingLineComment.range[0];
  while (point > start && /[ \t]/u.test(source[point - 1] ?? '')) point -= 1;
  return point;
}

function signalSeparator(before: string): string {
  if (before.endsWith('{')) return '';
  return before.endsWith(',') ? ' ' : ', ';
}

function releaseUseEdit(env: GateEnv, awaited: NodeRecord, receiver: string): GateEdit | undefined {
  const statement = parentOf(awaited);
  if (statement?.['type'] !== 'ExpressionStatement' || statement['expression'] !== awaited) {
    return undefined;
  }
  const text = preserveComments(
    env,
    rangeOf(statement),
    `if (${receiver}.closed) ${receiver}.pulse();`,
  );
  const branch = parentOf(statement);
  if (
    branch?.['type'] === 'IfStatement' &&
    branch['consequent'] === statement &&
    isRecord(branch['alternate'])
  ) {
    return { range: rangeOf(statement), text: `{ ${text} }` };
  }
  return { range: rangeOf(statement), text };
}

function referenceReason(
  env: GateEnv,
  reference: { readonly identifier: unknown; isWrite: () => boolean },
): string | undefined {
  const use = referenceUse(reference);
  if (use === undefined) return 'it is used as a value';
  const member = memberReferenceOf(use);
  if (member !== undefined) {
    return memberReferenceReason(env, member);
  }
  const { owner } = use;
  return owner?.['type'] === 'CallExpression'
    ? callReferenceReason(env, owner)
    : 'it is used as a value';
}

function memberReferenceReason(env: GateEnv, owner: NodeRecord): string | undefined {
  if (owner['computed'] === true) return 'it is used as a value';
  const name = memberName(owner);
  const call = parentOf(owner);
  if (name === 'whenOpen') return '`whenOpen` has no automatic rewrite';
  if (name === 'await' || name === 'release' || METHOD_TEXT[name] !== undefined) {
    const wrapped = awaitedUseOf(env, owner);
    if (wrapped !== undefined) return calledMemberReason(env, call ?? owner, owner, name);
  }
  if (!isMemberCall(call, owner)) return standaloneMemberReason(name);
  return calledMemberReason(env, call, owner, name);
}

function memberName(owner: NodeRecord): string {
  const member = owner['property'];
  return isRecord(member) && typeof member['name'] === 'string' ? member['name'] : '';
}

function isMemberCall(call: NodeRecord | undefined, owner: NodeRecord): call is NodeRecord {
  return call?.['type'] === 'CallExpression' && sameNode(call['callee'], owner);
}

function standaloneMemberReason(name: string): string {
  if (name === 'await' || name === 'release' || METHOD_TEXT[name] !== undefined) {
    return `\`${name}\` needs the \`await use(...)\` of an op body around it`;
  }
  return 'it is used as a value';
}

function calledMemberReason(
  env: GateEnv,
  call: NodeRecord,
  owner: NodeRecord,
  name: string,
): string | undefined {
  const wrapped = awaitedUseOf(env, owner);
  if (wrapped !== undefined && name === 'await') return signalEdit(env, wrapped.body).reason;
  return statementResultReason(wrapped, call, `the result of \`${name}\` is read`);
}

function callReferenceReason(env: GateEnv, call: NodeRecord): string | undefined {
  const member = callMember(call, env.bindings);
  if (member?.module !== 'Latch') return 'it is used as a value';
  return latchCallReason(env, call, member.member);
}

function latchCallReason(env: GateEnv, call: NodeRecord, member: string): string | undefined {
  if (member === 'isLatch') return '`isLatch` has no automatic rewrite';
  if (member === 'whenOpen') return '`whenOpen` has no automatic rewrite';
  const wrapped = awaitedUseOf(env, call);
  if (member === 'await') return awaitCallReason(env, wrapped);
  if (member === 'release') return releaseCallReason(call, wrapped);
  if (member === 'isOpen') return isOpenCallReason(call);
  if (METHOD_TEXT[member] !== undefined) return methodCallReason(call, member, wrapped);
  return 'it is used as a value';
}

function releaseCallReason(call: NodeRecord, wrapped: AwaitedUse | undefined): string | undefined {
  const resultReason = statementResultReason(wrapped, call, 'the result of `release` is read');
  return (
    resultReason ??
    (wrapped === undefined
      ? '`release` needs the `await use(...)` of an op body around it'
      : undefined)
  );
}

function isOpenCallReason(call: NodeRecord): string | undefined {
  return startsExpressionStatement(call) ? 'the result of `isOpen` starts a statement' : undefined;
}

function startsExpressionStatement(node: NodeRecord): boolean {
  let current = node;
  for (;;) {
    const parent = parentOf(current);
    if (parent?.['type'] === 'ExpressionStatement') return true;
    if (
      (parent?.['type'] === 'MemberExpression' && parent['object'] === current) ||
      (parent?.['type'] === 'CallExpression' && parent['callee'] === current)
    ) {
      current = parent;
      continue;
    }
    return false;
  }
}

function methodCallReason(
  call: NodeRecord,
  member: string,
  wrapped: AwaitedUse | undefined,
): string | undefined {
  const resultReason = statementResultReason(wrapped, call, `the result of \`${member}\` is read`);
  if (resultReason !== undefined) return resultReason;
  if ((member === 'open' || member === 'close') && wrapped === undefined) {
    return `\`${member}\` needs the \`await use(...)\` of an op body around it`;
  }
  return undefined;
}

function awaitCallReason(env: GateEnv, wrapped: AwaitedUse | undefined): string | undefined {
  return wrapped === undefined
    ? '`await` needs the `await use(...)` of an op body around it'
    : signalEdit(env, wrapped.body).reason;
}

function statementResultReason(
  wrapped: AwaitedUse | undefined,
  call: NodeRecord,
  reason: string,
): string | undefined {
  const statement = wrapped === undefined ? parentOf(call) : parentOf(wrapped.awaited);
  return statement?.['type'] === 'ExpressionStatement' ? undefined : reason;
}

function simpleMakerEdit(env: GateEnv, maker: NodeRecord, gateName: string): GateEdit {
  const start = initialState(env.sourceCode, maker);
  const text = start === undefined ? `${gateName}()` : `${gateName}({ startOpen: ${start} })`;
  const holder = holderOf(maker);
  const value = holder?.['init'];
  return { range: isRecord(value) ? rangeOf(value) : rangeOf(maker), text };
}

function referenceEdit(
  env: GateEnv,
  reference: { readonly identifier: unknown; isWrite: () => boolean },
  variableName: string,
): readonly GateEdit[] | undefined {
  const use = referenceUse(reference);
  if (reference.isWrite() || use === undefined) return undefined;
  const member = memberReferenceOf(use);
  if (member !== undefined) {
    return memberReferenceEdit(env, member, variableName);
  }
  const { owner } = use;
  return owner?.['type'] === 'CallExpression'
    ? callReferenceEdit(env, owner, variableName)
    : undefined;
}

function referenceUse(reference: {
  readonly identifier: unknown;
  isWrite: () => boolean;
}): { readonly identifier: NodeRecord; readonly owner: NodeRecord | undefined } | undefined {
  if (!isRecord(reference.identifier)) return undefined;
  return { identifier: reference.identifier, owner: parentOf(reference.identifier) };
}

function memberReferenceOf(
  use: NonNullable<ReturnType<typeof referenceUse>>,
): NodeRecord | undefined {
  const { identifier, owner } = use;
  return owner?.['type'] === 'MemberExpression' && sameNode(owner['object'], identifier)
    ? owner
    : undefined;
}

function memberReferenceEdit(
  env: GateEnv,
  owner: NodeRecord,
  variableName: string,
): readonly GateEdit[] | undefined {
  const name = memberName(owner);
  const parent = parentOf(owner);
  const direct = directMemberEdit(parent, owner, name, variableName);
  if (direct !== undefined) return direct;
  return wrappedMemberEdit(env, owner, name, variableName);
}

function directMemberEdit(
  parent: NodeRecord | undefined,
  owner: NodeRecord,
  name: string,
  variableName: string,
): readonly GateEdit[] | undefined {
  if (owner['computed'] === true) return undefined;
  if (isMemberCall(parent, owner)) {
    const method = METHOD_TEXT[name];
    return method === undefined
      ? undefined
      : [{ range: rangeOf(parent), text: `${variableName}.${method}()` }];
  }
  return name === 'isOpen'
    ? [{ range: rangeOf(owner), text: isOpenText(owner, variableName) }]
    : undefined;
}

function isReadAsMember(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return (
    (parent?.['type'] === 'TSNonNullExpression' && parent['expression'] === node) ||
    (parent?.['type'] === 'MemberExpression' && sameNode(parent['object'], node))
  );
}

function isOpenText(node: NodeRecord, variableName: string): string {
  const text = `!${variableName}.closed`;
  return isReadAsMember(node) ? `(${text})` : text;
}

function wrappedMemberEdit(
  env: GateEnv,
  owner: NodeRecord,
  name: string,
  variableName: string,
): readonly GateEdit[] | undefined {
  const wrapped = awaitedUseOf(env, owner);
  if (wrapped === undefined) return undefined;
  if (name === 'await') return waitEdits(env, wrapped, variableName);
  if (name === 'release') {
    const edit = releaseUseEdit(env, wrapped.awaited, variableName);
    return edit === undefined ? undefined : [edit];
  }
  const method = METHOD_TEXT[name];
  return method === undefined
    ? undefined
    : [{ range: wrapped.range, text: `${variableName}.${method}()` }];
}

function callReferenceEdit(
  env: GateEnv,
  call: NodeRecord,
  variableName: string,
): readonly GateEdit[] | undefined {
  const member = callMember(call, env.bindings);
  if (member?.module !== 'Latch') return undefined;
  return latchCallEdit(env, call, member.member, variableName);
}

function latchCallEdit(
  env: GateEnv,
  call: NodeRecord,
  member: string,
  variableName: string,
): readonly GateEdit[] | undefined {
  if (member === 'isLatch') return [];
  if (member === 'isOpen') return [{ range: rangeOf(call), text: isOpenText(call, variableName) }];
  const wrapped = awaitedUseOf(env, call);
  if (member === 'await') return awaitCallEdit(env, wrapped, variableName);
  if (member === 'release') return releaseCallEdit(env, wrapped, variableName);
  const method = METHOD_TEXT[member];
  const range = wrapped?.range ?? rangeOf(call);
  return method === undefined ? undefined : [{ range, text: `${variableName}.${method}()` }];
}

function awaitCallEdit(
  env: GateEnv,
  wrapped: AwaitedUse | undefined,
  variableName: string,
): readonly GateEdit[] | undefined {
  return wrapped === undefined ? undefined : waitEdits(env, wrapped, variableName);
}

function releaseCallEdit(
  env: GateEnv,
  wrapped: AwaitedUse | undefined,
  variableName: string,
): readonly GateEdit[] | undefined {
  if (wrapped === undefined) return undefined;
  const edit = releaseUseEdit(env, wrapped.awaited, variableName);
  return edit === undefined ? undefined : [edit];
}

function waitEdits(
  env: GateEnv,
  wrapped: AwaitedUse,
  variableName: string,
): readonly GateEdit[] | undefined {
  const signal = signalEdit(env, wrapped.body);
  if (signal.reason !== undefined) return undefined;
  const property = signal.name === 'signal' ? 'signal' : `signal: ${signal.name}`;
  const edits: GateEdit[] = [
    {
      range: wrapped.range,
      text: preserveComments(env, wrapped.range, `await ${variableName}.wait({ ${property} })`),
    },
  ];
  if (signal.edit !== undefined) edits.push(signal.edit);
  return edits;
}

function preserveComments(env: GateEnv, range: readonly [number, number], text: string): string {
  const source = env.sourceCode.text;
  const startOfLine = source.lastIndexOf('\n', range[0] - 1) + 1;
  const before = source.slice(startOfLine, range[0]);
  const indent = /^\s*$/u.test(before) ? before : '';
  const comments = env.sourceCode
    .getAllComments()
    .filter((comment) => comment.range[0] >= range[0] && comment.range[1] <= range[1]);
  let prefix = '';
  for (const comment of comments) {
    const value = source.slice(comment.range[0], comment.range[1]);
    prefix += comment.type === 'Line' ? `${value}\n${indent}` : `${value} `;
  }
  return `${prefix}${text}`;
}

export function planGate(env: GateEnv, call: NodeRecord): GatePlan | undefined {
  return isLatchMaker(call, env.bindings) ? makerPlan(env, call) : otherLatchPlan(env, call);
}

function otherLatchPlan(env: GateEnv, call: NodeRecord): GatePlan | undefined {
  const member = callMember(call, env.bindings);
  if (member?.module !== 'Latch' || !isLatchReadName(member.member)) return undefined;
  if (makerOwnsCall(call, env)) return undefined;
  const argument = nodesOf(call['arguments'])[0];
  const argumentName = argument === undefined ? '' : nameOf(argument);
  const name = argumentName !== '' ? argumentName : 'latch';
  const reason = otherLatchReason(member.member);
  return { kind: 'manual', name, reason };
}

function otherLatchReason(member: string): string {
  if (member === 'isLatch') return '`isLatch` has no automatic rewrite';
  if (member === 'whenOpen') return '`whenOpen` has no automatic rewrite';
  return 'the call that makes it cannot be followed';
}

function isLatchReadName(member: string): boolean {
  return LATCH_READ_NAMES.has(member);
}

interface MakerHolder {
  readonly holder: NodeRecord;
  readonly id: NodeRecord;
  readonly declaration: NodeRecord;
  readonly name: string;
  readonly variable: NonNullable<ReturnType<typeof variableOf>>;
}

function makerPlan(env: GateEnv, call: NodeRecord): GatePlan {
  const argumentsList = nodesOf(call['arguments']);
  if (
    argumentsList.length > 1 ||
    argumentsList.some((argument) => argument['type'] === 'SpreadElement')
  ) {
    return { kind: 'manual', name: makerName(call), reason: 'its arguments are spread' };
  }
  if (awaitedHolder(call) !== undefined && awaitedUseOf(env, call) === undefined) {
    return {
      kind: 'manual',
      name: makerName(call),
      reason: '`make` needs the `await use(...)` of an op body around it',
    };
  }
  if (isInsideEffectGenerator(asNode(call), env.bindings)) {
    return { kind: 'pending', name: 'latch' };
  }
  const held = makerHolder(env, call);
  if ('kind' in held) return held;
  return rewriteHolder(env, call, held);
}

function makerName(call: NodeRecord): string {
  const holder = holderOf(unwrapMakerValue(call)) ?? conditionalMakerHolder(call);
  const id = holder?.['id'];
  if (isRecord(id) && isBindingIdentifier(id) && typeof id['name'] === 'string') return id['name'];
  const assignment = parentOf(call);
  if (assignment?.['type'] !== 'AssignmentExpression' || !isRecord(assignment['left']))
    return 'latch';
  const name = nameOf(assignment['left']);
  return name !== '' ? name : 'latch';
}

function conditionalMakerHolder(call: NodeRecord): NodeRecord | undefined {
  let value = call;
  for (;;) {
    const parent = parentOf(value);
    if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === value) return parent;
    if (parent === undefined || !MAKER_VALUE_WRAPPERS.has(String(parent['type']))) return undefined;
    value = parent;
  }
}

function unwrapMakerValue(call: NodeRecord): NodeRecord {
  let value = call;
  for (;;) {
    const parent = parentOf(value);
    if (
      parent === undefined ||
      !MAKER_VALUE_WRAPPERS.has(String(parent['type'])) ||
      parent['expression'] !== value
    )
      break;
    value = parent;
  }
  return value;
}

function makerHolder(env: GateEnv, call: NodeRecord): MakerHolder | GatePlan {
  const holder = holderOf(call);
  const id = holder?.['id'];
  if (!isPlainConstHolder(holder, id) || !isRecord(id)) {
    return { kind: 'manual', name: makerName(call), reason: 'no plain `const` holds it' };
  }
  const declaration = parentOf(holder);
  if (declaration === undefined)
    return { kind: 'manual', name: makerName(call), reason: 'no plain `const` holds it' };
  const idNode = id;
  const name = String(idNode['name']);
  if (isExported(declaration)) {
    return { kind: 'manual', name, reason: 'it is exported' };
  }
  if (holder['definite'] === true)
    return { kind: 'manual', name, reason: 'no plain `const` holds it' };
  const variable = variableOf(env, holder, name);
  if (variable === undefined) return { kind: 'manual', name, reason: 'no plain `const` holds it' };
  if (hasExtraWrite(variable, idNode)) {
    return { kind: 'manual', name, reason: 'it is used as a value' };
  }
  return { holder, id: idNode, declaration, name, variable };
}

function isPlainConstHolder(holder: NodeRecord | undefined, id: unknown): holder is NodeRecord {
  if (!isRecord(id) || !isBindingIdentifier(id)) return false;
  if (id['typeAnnotation'] !== undefined && id['typeAnnotation'] !== null) return false;
  const declaration = holder === undefined ? undefined : parentOf(holder);
  return (
    holder !== undefined &&
    declaration?.['type'] === 'VariableDeclaration' &&
    declaration['kind'] === 'const'
  );
}

function isExported(declaration: NodeRecord): boolean {
  return parentOf(declaration)?.['type'] === 'ExportNamedDeclaration';
}

function hasExtraWrite(
  variable: NonNullable<ReturnType<typeof variableOf>>,
  id: NodeRecord,
): boolean {
  return variable.references.some(
    (reference) => reference.isWrite() && !sameRange(reference.identifier, id),
  );
}

function sameRange(left: unknown, right: unknown): boolean {
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftRange = rangeOf(left);
  const rightRange = rangeOf(right);
  return leftRange[0] === rightRange[0] && leftRange[1] === rightRange[1];
}

function rewriteHolder(env: GateEnv, call: NodeRecord, held: MakerHolder): GatePlan {
  const { id, name, variable } = held;
  const edits: GateEdit[] = [];
  for (const reference of variable.references) {
    if (sameRange(reference.identifier, id)) continue;
    if (
      isRecord(reference.identifier) &&
      isInsideEffectGenerator(asNode(reference.identifier), env.bindings)
    ) {
      return { kind: 'pending', name };
    }
    const reason = referenceReason(env, reference);
    if (reason !== undefined) return { kind: 'manual', name, reason };
    const edit = referenceEdit(env, reference, name);
    if (edit === undefined) return { kind: 'manual', name, reason: 'it is used as a value' };
    for (const candidate of edit) addUniqueEdit(edits, candidate);
  }
  const importPlan = gateImportPlan(env, call, name);
  if (importPlan.kind !== 'ready') return importPlan;
  edits.unshift(simpleMakerEdit(env, call, importPlan.local));
  edits.unshift(...importPlan.edits);
  return { kind: 'auto', name, edits };
}

function addUniqueEdit(edits: GateEdit[], candidate: GateEdit): void {
  if (
    edits.some(
      (edit) =>
        edit.range[0] === candidate.range[0] &&
        edit.range[1] === candidate.range[1] &&
        edit.text === candidate.text,
    )
  )
    return;
  edits.push(candidate);
}

type GateImportPlan =
  | { readonly kind: 'ready'; readonly local: string; readonly edits: readonly GateEdit[] }
  | Extract<GatePlan, { kind: 'pending-import' }>
  | Extract<GatePlan, { kind: 'manual' }>;

function gateImportPlan(env: GateEnv, call: NodeRecord, name: string): GateImportPlan {
  const binding = gateImport(env.sourceCode);
  const gateName = binding.local;
  if (binding.source !== '') {
    const visible = visibleVariable(scopeAt(env.sourceCode, call), gateName);
    if (visible?.defs.some((definition) => definition.type === 'ImportBinding') !== true) {
      return { kind: 'manual', name, reason: `the name \`${gateName}\` is hidden` };
    }
    return { kind: 'ready', local: gateName, edits: [] };
  }
  const declarations = importDeclarations(env);
  const style = styleForMaker(declarations);
  if (style === undefined) return { kind: 'pending-import', name, local: gateName };
  const source = sourceFor('@better-effect/sync', style);
  return { kind: 'ready', local: gateName, edits: importEdit(env, declarations, source, gateName) };
}

function importDeclarations(env: GateEnv): NodeRecord[] {
  return nodesOf(env.sourceCode.ast.body).filter(
    (statement) => statement['type'] === 'ImportDeclaration',
  );
}

function importEdit(
  env: GateEnv,
  declarations: readonly NodeRecord[],
  source: string,
  local: string,
): readonly GateEdit[] {
  const existing = declarations.find((statement) => importSource(statement) === source);
  const specifier = local === 'gate' ? 'gate' : `gate as ${local}`;
  if (existing !== undefined && existing['importKind'] !== 'type') {
    const named = nodesOf(existing['specifiers']).filter(
      (item) => item['type'] === 'ImportSpecifier',
    );
    if (named.length === nodesOf(existing['specifiers']).length && named.at(-1) !== undefined) {
      const last = named.at(-1);
      if (last !== undefined)
        return [{ range: [rangeOf(last)[1], rangeOf(last)[1]], text: `, ${specifier}` }];
    }
    const end = rangeOf(existing)[1];
    return [
      {
        range: [end, end],
        text: `${lineEnding(env.sourceCode.text)}import { ${specifier} } from '${source}';`,
      },
    ];
  }
  const last = declarations.at(-1);
  const end = last === undefined ? 0 : rangeOf(last)[1];
  const prefix = end === 0 ? '' : lineEnding(env.sourceCode.text);
  return [{ range: [end, end], text: `${prefix}import { ${specifier} } from '${source}';` }];
}

function importSource(statement: NodeRecord): string | undefined {
  const source = statement['source'];
  return statement['type'] === 'ImportDeclaration' &&
    isRecord(source) &&
    typeof source['value'] === 'string'
    ? source['value']
    : undefined;
}
