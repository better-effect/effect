import {
  asNode,
  asRecord,
  enclosing,
  isRecord,
  keyTextOf,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import { contextAccessOf, isFunctionNode } from '../../kit/core-ops.ts';
import { declaredVariablesAt, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { isEmittedCallee } from '../../kit/emitted-names.ts';
import { ERASED_WRAPPERS } from '../../kit/platform-globals.ts';
import { isMergeTarget } from '../migrate-imports/plan.ts';
import { lineEnding, sourceFor, styleForMaker } from '../migrate-imports/support.ts';
import {
  freshGateLocal,
  freshSignalLocal,
  importedGateLocals,
  initialState,
  isEffectfulMaker,
  isLatchMaker,
  makerOwnsCall,
  resolvedCallMember,
} from './gate-bindings.ts';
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

type Operation = { readonly edits: readonly GateEdit[] } | { readonly reason: string };

interface Reference {
  readonly identifier: unknown;
  isWrite: () => boolean;
}

interface GateMethod {
  readonly method: 'open' | 'close';
  readonly isUnsafe: boolean;
}

const METHODS: ReadonlyMap<string, GateMethod> = new Map<string, GateMethod>([
  ['open', { method: 'open', isUnsafe: false }],
  ['openUnsafe', { method: 'open', isUnsafe: true }],
  ['unsafeOpen', { method: 'open', isUnsafe: true }],
  ['close', { method: 'close', isUnsafe: false }],
  ['closeUnsafe', { method: 'close', isUnsafe: true }],
  ['unsafeClose', { method: 'close', isUnsafe: true }],
]);
const LATCH_READ_NAMES: ReadonlySet<string> = new Set([
  ...METHODS.keys(),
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
const STATEMENT_BODY_OWNERS: ReadonlySet<string> = new Set([
  'WhileStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'LabeledStatement',
  'WithStatement',
]);
const SYNC_SOURCES: readonly string[] = Object.freeze([
  '@better-effect/sync',
  '@better-effect/kit/sync',
]);

export const AS_VALUE = 'it is used as a value';
const NO_CONST = 'no plain `const` holds it';
export const NOT_SIGNAL = '`signal` is not the signal of the op at its wait';

export type GateVariable = NonNullable<ReturnType<typeof visibleVariable>>;

const needsUse = (member: string): string =>
  `\`${member}\` needs the \`await use(...)\` of an op body around it`;
const resultRead = (member: string): string => `the result of \`${member}\` is read`;
const noRewrite = (member: string): string => `\`${member}\` has no automatic rewrite`;

function nameOf(node: NodeRecord): string {
  if (node['type'] === 'Identifier' && typeof node['name'] === 'string') return node['name'];
  if (node['type'] === 'ThisExpression') return 'this';
  return node['type'] === 'MemberExpression' ? memberPathName(node) : '';
}

function memberPathName(node: NodeRecord): string {
  if (node['computed'] === true) return '';
  const object = node['object'];
  const property = node['property'];
  if (!isRecord(object) || !isRecord(property) || typeof property['name'] !== 'string') return '';
  const base = nameOf(object);
  if (base === '') return '';
  const key = `${property['type'] === 'PrivateIdentifier' ? '#' : ''}${property['name']}`;
  return `${base}.${key}`;
}

function variableOf(env: GateEnv, declaration: NodeRecord, name: string): GateVariable | undefined {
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

function sameRange(left: unknown, right: unknown): boolean {
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftRange = rangeOf(left);
  const rightRange = rangeOf(right);
  return leftRange[0] === rightRange[0] && leftRange[1] === rightRange[1];
}

export function delegatedYield(node: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(node);
  return parent?.['type'] === 'YieldExpression' &&
    parent['delegate'] === true &&
    sameNode(parent['argument'], node)
    ? parent
    : undefined;
}

function delegatedInitializer(call: NodeRecord): NodeRecord | undefined {
  const yielded = delegatedYield(call);
  return yielded === undefined ? undefined : variableHolder(yielded);
}

function holderOf(call: NodeRecord): NodeRecord | undefined {
  return variableHolder(call) ?? awaitedHolder(call);
}

export interface AwaitedUse {
  readonly range: readonly [number, number];
  readonly body: NodeRecord;
  readonly awaited: NodeRecord;
}

export function awaitedUseOf(env: GateEnv, node: NodeRecord): AwaitedUse | undefined {
  const call = parentOf(node);
  if (call?.['type'] !== 'CallExpression') return undefined;
  if (!isSoleAwaitedArgument(node, call)) return undefined;
  const body = opBodyFor(env, call);
  if (body === undefined || !isOwnUse(env, body, call)) return undefined;
  const awaited = parentOf(call);
  if (awaited === undefined) return undefined;
  return { range: rangeOf(awaited), body, awaited };
}

function opBodyFor(env: GateEnv, node: NodeRecord): NodeRecord | undefined {
  return enclosing(node, (ancestor) => isFunctionNode(ancestor) && isOpCallback(env, ancestor));
}

function isOpCallback(env: GateEnv, body: NodeRecord): boolean {
  const call = parentOf(body);
  if (call?.['type'] !== 'CallExpression' || !sameNode(nodesOf(call['arguments'])[0], body))
    return false;
  const factory = call['callee'];
  return (
    isRecord(factory) &&
    factory['type'] === 'CallExpression' &&
    isEmittedCallee(env.sourceCode, factory['callee'], 'op')
  );
}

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

function isOwnUse(env: GateEnv, body: NodeRecord, call: NodeRecord): boolean {
  const access = contextAccessOf(body, 'use');
  const callee = call['callee'];
  if (
    access?.kind !== 'destructured' ||
    !isRecord(callee) ||
    !isBindingIdentifier(callee) ||
    callee['name'] !== access.name
  ) {
    return false;
  }
  const parameter = useParameterId(body, access.name);
  return (
    parameter !== undefined &&
    isUnwrittenParameter(visibleVariable(scopeAt(env.sourceCode, callee), access.name), parameter)
  );
}

function isUnwrittenParameter(
  variable: ReturnType<typeof visibleVariable>,
  parameter: NodeRecord,
): boolean {
  if (variable?.identifiers.length !== 1) return false;
  return (
    variable.defs.some((definition) => definition.type === 'Parameter') &&
    sameRange(variable.identifiers[0], parameter) &&
    !variable.references.some(
      (reference) => reference.isWrite() && !sameRange(reference.identifier, parameter),
    )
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

export type SignalBinding =
  | { readonly name: string; readonly edit?: GateEdit }
  | { readonly reason: string };

export function signalEdit(env: GateEnv, wrapped: AwaitedUse, receiver: string): SignalBinding {
  const param = nodesOf(wrapped.body['params'])[0];
  if (!isRecord(param) || param['type'] !== 'ObjectPattern' || isRecord(param['typeAnnotation'])) {
    return { reason: 'the context at its wait has a type' };
  }
  const existing = nodesOf(param['properties']).filter(isSignalProperty);
  const [first] = existing;
  if (first === undefined) return addedSignal(env, wrapped, param, receiver);
  if (existing.length > 1) return { reason: NOT_SIGNAL };
  return existingSignal(env, first, wrapped.awaited);
}

function isSignalProperty(property: NodeRecord): boolean {
  return property['type'] === 'Property' && keyTextOf(property) === 'signal';
}

function existingSignal(env: GateEnv, property: NodeRecord, site: NodeRecord): SignalBinding {
  const value = property['value'];
  if (!isRecord(value) || value['type'] !== 'Identifier' || typeof value['name'] !== 'string') {
    return { reason: NOT_SIGNAL };
  }
  const variable = visibleVariable(scopeAt(env.sourceCode, site), value['name']);
  return isUnwrittenParameter(variable, value) ? { name: value['name'] } : { reason: NOT_SIGNAL };
}

function restReason(env: GateEnv, param: NodeRecord, rest: NodeRecord): string | undefined {
  const argument = rest['argument'];
  if (!isRecord(argument) || typeof argument['name'] !== 'string') return NOT_SIGNAL;
  const name = argument['name'];
  const variable =
    visibleVariable(scopeAt(env.sourceCode, argument), name) ??
    declaredVariablesAt(env.sourceCode, param).find((candidate) => candidate.name === name);
  return variable?.references.some((reference) => !reference.isWrite()) === true
    ? 'the rest of the context at its wait is read'
    : undefined;
}

function addedSignal(
  env: GateEnv,
  wrapped: AwaitedUse,
  param: NodeRecord,
  receiver: string,
): SignalBinding {
  const rest = nodesOf(param['properties']).find((property) => property['type'] === 'RestElement');
  const reason = rest === undefined ? undefined : restReason(env, param, rest);
  if (reason !== undefined) return { reason };
  if (isDeclaredWithin(env, wrapped, 'signal')) return { reason: NOT_SIGNAL };
  const gateLocal = gateConstructorInside(env, wrapped, receiver);
  const isCaptured =
    scopeAt(env.sourceCode, wrapped.body)?.through.some(
      (reference) => reference.identifier.name === 'signal',
    ) ?? false;
  const name =
    isCaptured || gateLocal === 'signal' ? freshSignalLocal(env.sourceCode, gateLocal) : 'signal';
  return { name, edit: signalPropertyEdit(env, param, rest, name) };
}

function gateConstructorInside(
  env: GateEnv,
  wrapped: AwaitedUse,
  receiver: string,
): string | undefined {
  const variable = visibleVariable(scopeAt(env.sourceCode, wrapped.awaited), receiver);
  if (variable === undefined) return undefined;
  const [start, end] = rangeOf(wrapped.body);
  const definedInside = variable.defs.some((definition) => {
    const node = definition.node;
    if (!isRecord(node)) return false;
    const [from, to] = rangeOf(node);
    return from >= start && to <= end;
  });
  if (!definedInside) return undefined;
  const scope = scopeAt(env.sourceCode, wrapped.awaited);
  return importedGateLocals(env.sourceCode).find((local) => visibleGateImport(scope, local));
}

function visibleGateImport(scope: ReturnType<typeof scopeAt>, local: string): boolean {
  const variable = visibleVariable(scope, local);
  return variable?.defs.some((definition) => definition.type === 'ImportBinding') === true;
}

function isDeclaredWithin(env: GateEnv, wrapped: AwaitedUse, name: string): boolean {
  const [start, end] = rangeOf(wrapped.body);
  let scope = scopeAt(env.sourceCode, wrapped.awaited);
  while (scope !== null) {
    const [from, to] = rangeOf(asRecord(scope.block));
    if (from < start || to > end) return false;
    if (scope.set.has(name)) return true;
    scope = scope.upper;
  }
  return false;
}

function signalPropertyEdit(
  env: GateEnv,
  param: NodeRecord,
  rest: NodeRecord | undefined,
  local: string,
): GateEdit {
  const [start, end] = rangeOf(param);
  const rawPoint = rest === undefined ? end - 1 : rangeOf(rest)[0];
  const point = signalInsertionPoint(env, start, rawPoint);
  const previous = env.sourceCode
    .getTokens(asNode(param))
    .findLast((token) => token.range[1] <= rawPoint);
  const binding = local === 'signal' ? 'signal' : `signal: ${local}`;
  const text = `${binding}${rest === undefined ? '' : ','}`;
  if (previous === undefined || previous.value === ',') {
    return { range: [point, point], text: ` ${text}` };
  }
  const from = previous.range[1];
  return { range: [from, point], text: `,${env.sourceCode.text.slice(from, point)} ${text}` };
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

function absorbsElse(statement: NodeRecord): boolean {
  let current = statement;
  for (;;) {
    const parent = parentOf(current);
    if (parent?.['type'] === 'IfStatement') {
      if (sameNode(parent['consequent'], current)) return isRecord(parent['alternate']);
    } else if (
      parent === undefined ||
      !STATEMENT_BODY_OWNERS.has(String(parent['type'])) ||
      !sameNode(parent['body'], current)
    ) {
      return false;
    }
    current = parent;
  }
}

function releaseOperation(env: GateEnv, statement: NodeRecord, receiver: string): Operation {
  const range = rangeOf(statement);
  const text = preserveComments(env, range, `if (${receiver}.closed) ${receiver}.pulse();`);
  return { edits: [{ range, text: absorbsElse(statement) ? `{ ${text} }` : text }] };
}

function waitText(env: GateEnv, wrapped: AwaitedUse, wait: string): string {
  if (parentOf(wrapped.awaited)?.['type'] === 'ExpressionStatement') {
    return preserveComments(env, wrapped.range, `await ${wait}`);
  }
  return `await ${preserveComments(env, wrapped.range, wait)}`;
}

function waitOperation(env: GateEnv, wrapped: AwaitedUse, receiver: string): Operation {
  const signal = signalEdit(env, wrapped, receiver);
  if ('reason' in signal) return signal;
  const property = signal.name === 'signal' ? 'signal' : `signal: ${signal.name}`;
  const text = waitText(env, wrapped, `${receiver}.wait({ ${property} })`);
  const edit = { range: wrapped.range, text };
  return { edits: signal.edit === undefined ? [edit] : [edit, signal.edit] };
}

interface EffectfulSite {
  readonly node: NodeRecord;
  readonly call: NodeRecord | undefined;
  readonly name: string;
  readonly receiver: string;
}

function unwrappedReason(call: NodeRecord | undefined, name: string): string {
  return call !== undefined && parentOf(call)?.['type'] !== 'ExpressionStatement'
    ? resultRead(name)
    : needsUse(name);
}

function effectfulOperation(env: GateEnv, site: EffectfulSite): Operation {
  const { name, receiver } = site;
  const wrapped = awaitedUseOf(env, site.node);
  if (wrapped === undefined) return { reason: unwrappedReason(site.call, name) };
  if (name === 'await') return waitOperation(env, wrapped, receiver);
  const statement = parentOf(wrapped.awaited);
  if (statement?.['type'] !== 'ExpressionStatement') return { reason: resultRead(name) };
  if (name === 'release') return releaseOperation(env, statement, receiver);
  const method = METHODS.get(name);
  return method === undefined
    ? { reason: AS_VALUE }
    : { edits: [{ range: wrapped.range, text: `${receiver}.${method.method}()` }] };
}

function unsafeOperation(call: NodeRecord, name: string, text: string): Operation {
  return parentOf(call)?.['type'] === 'ExpressionStatement'
    ? { edits: [{ range: rangeOf(call), text }] }
    : { reason: resultRead(name) };
}

function memberName(owner: NodeRecord): string {
  const member = owner['property'];
  return isRecord(member) && typeof member['name'] === 'string' ? member['name'] : '';
}

function isMemberCall(call: NodeRecord | undefined, owner: NodeRecord): call is NodeRecord {
  return call?.['type'] === 'CallExpression' && sameNode(call['callee'], owner);
}

function unsafeMemberOperation(owner: NodeRecord, method: GateMethod, receiver: string): Operation {
  const call = parentOf(owner);
  const name = memberName(owner);
  if (!isMemberCall(call, owner)) return { reason: needsUse(name) };
  if (nodesOf(call['arguments']).length > 0) return { reason: AS_VALUE };
  return unsafeOperation(call, name, `${receiver}.${method.method}()`);
}

function memberOperation(env: GateEnv, owner: NodeRecord, receiver: string): Operation {
  if (owner['computed'] === true) return { reason: AS_VALUE };
  const name = memberName(owner);
  if (name === 'whenOpen') return { reason: noRewrite(name) };
  const method = METHODS.get(name);
  if (method?.isUnsafe === true) return unsafeMemberOperation(owner, method, receiver);
  if (method === undefined && name !== 'await' && name !== 'release') return { reason: AS_VALUE };
  const parent = parentOf(owner);
  const call = isMemberCall(parent, owner) ? parent : undefined;
  return effectfulOperation(env, { node: owner, call, name, receiver });
}

function sharesStatementStart(node: NodeRecord): boolean {
  const statement = enclosing(node, (ancestor) => ancestor['type'] === 'ExpressionStatement');
  return statement !== undefined && rangeOf(statement)[0] === rangeOf(node)[0];
}

function isReadAsMember(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return (
    (parent?.['type'] === 'TSNonNullExpression' && parent['expression'] === node) ||
    (parent?.['type'] === 'MemberExpression' && sameNode(parent['object'], node))
  );
}

function isOpenOperation(call: NodeRecord, receiver: string): Operation {
  const isWrapped = isReadAsMember(call);
  if (isWrapped && sharesStatementStart(call)) {
    return { reason: 'the result of `isOpen` starts a statement' };
  }
  const text = `!${receiver}.closed`;
  return { edits: [{ range: rangeOf(call), text: isWrapped ? `(${text})` : text }] };
}

interface LatchCall {
  readonly call: NodeRecord;
  readonly member: string;
  readonly receiver: string;
}

function latchCallOperation(env: GateEnv, site: LatchCall): Operation {
  const { call, member: name, receiver } = site;
  if (name === 'isOpen') return isOpenOperation(call, receiver);
  const method = METHODS.get(name);
  if (method?.isUnsafe === true) {
    return unsafeOperation(call, name, `${receiver}.${method.method}()`);
  }
  if (method === undefined && name !== 'await' && name !== 'release') return { reason: AS_VALUE };
  return effectfulOperation(env, {
    node: call,
    call: name === 'await' ? undefined : call,
    name,
    receiver,
  });
}

function callOperation(
  env: GateEnv,
  call: NodeRecord,
  identifier: NodeRecord,
  receiver: string,
): Operation {
  const member = resolvedCallMember(call, env.bindings);
  if (member?.module !== 'Latch') return { reason: AS_VALUE };
  const name = member.member;
  if (name === 'isLatch' || name === 'whenOpen') return { reason: noRewrite(name) };
  const args = nodesOf(call['arguments']);
  if (args.length !== 1 || !sameNode(args[0], identifier)) return { reason: AS_VALUE };
  return latchCallOperation(env, { call, member: name, receiver });
}

function referenceOperation(env: GateEnv, reference: Reference, receiver: string): Operation {
  const identifier = reference.identifier;
  if (reference.isWrite() || !isRecord(identifier)) return { reason: AS_VALUE };
  const owner = parentOf(identifier);
  if (owner?.['type'] === 'MemberExpression' && sameNode(owner['object'], identifier)) {
    return memberOperation(env, owner, receiver);
  }
  return owner?.['type'] === 'CallExpression'
    ? callOperation(env, owner, identifier, receiver)
    : { reason: AS_VALUE };
}

function simpleMakerEdit(env: GateEnv, maker: NodeRecord, gateName: string): GateEdit {
  const start = initialState(env.sourceCode, maker);
  const text = start === undefined ? `${gateName}()` : `${gateName}({ startOpen: ${start} })`;
  return { range: makerReplacementRange(maker), text };
}

export function makerReplacementRange(call: NodeRecord): readonly [number, number] {
  const holder = holderOf(call);
  const value = holder?.['init'];
  return isRecord(value) ? rangeOf(value) : rangeOf(call);
}

export function preserveComments(
  env: GateEnv,
  range: readonly [number, number],
  text: string,
): string {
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
  const member = resolvedCallMember(call, env.bindings);
  if (member?.module !== 'Latch' || !LATCH_READ_NAMES.has(member.member)) return undefined;
  if (makerOwnsCall(call, env)) return undefined;
  const argument = nodesOf(call['arguments'])[0];
  const argumentName = argument === undefined ? '' : nameOf(argument);
  const name = argumentName !== '' ? argumentName : 'latch';
  return { kind: 'manual', name, reason: 'the call that makes it cannot be followed' };
}

export interface MakerHolder {
  readonly holder: NodeRecord;
  readonly id: NodeRecord;
  readonly declaration: NodeRecord;
  readonly name: string;
  readonly variable: GateVariable;
}

function makerPlan(env: GateEnv, call: NodeRecord): GatePlan {
  if (isInsideEffectGenerator(asNode(call), env.bindings)) {
    return { kind: 'pending', name: 'latch' };
  }
  const receiver = receiverBinding(env, call);
  if (receiver !== undefined && generatorUse(env, receiver.variable)) {
    return { kind: 'pending', name: receiver.name };
  }
  const reason = makerReason(env, call);
  if (reason !== undefined) return { kind: 'manual', name: makerName(call), reason };
  const held = makerHolder(env, call, isEffectfulMaker(call, env.bindings));
  if ('kind' in held) return held;
  return rewriteHolder(env, call, held);
}

export function generatorUse(env: GateEnv, variable: GateVariable): boolean {
  return variable.references.some((reference) => referenceInGenerator(env, reference));
}

function referenceInGenerator(env: GateEnv, reference: { readonly identifier: unknown }): boolean {
  return (
    isRecord(reference.identifier) &&
    isInsideEffectGenerator(asNode(reference.identifier), env.bindings)
  );
}

export function receiverBinding(
  env: GateEnv,
  call: NodeRecord,
): { readonly name: string; readonly variable: GateVariable } | undefined {
  const value = outwardValue(call);
  const parent = parentOf(value);
  if (parent === undefined) return undefined;
  const bound = receiverName(parent, value);
  if (bound === undefined) return undefined;
  const variable = variableOf(env, parent, bound);
  return variable === undefined ? undefined : { name: bound, variable };
}

function makerReason(env: GateEnv, call: NodeRecord): string | undefined {
  const argumentsList = nodesOf(call['arguments']);
  if (
    argumentsList.length > 1 ||
    argumentsList.some((argument) => argument['type'] === 'SpreadElement')
  ) {
    return 'its arguments are spread';
  }
  if (!isEffectfulMaker(call, env.bindings) || awaitedUseOf(env, call) !== undefined) {
    return undefined;
  }
  return needsUse(resolvedCallMember(call, env.bindings)?.member ?? 'make');
}

export function makerName(call: NodeRecord, fallback = 'latch'): string {
  const value = outwardValue(call);
  const parent = parentOf(value);
  if (parent === undefined) return fallback;
  if (isMatchingDeclarator(parent, value)) {
    return bindingName(parent['id']) ?? fallback;
  }
  return assignedName(parent, value, fallback);
}

function isMatchingDeclarator(parent: NodeRecord, value: NodeRecord): boolean {
  return parent['type'] === 'VariableDeclarator' && sameNode(parent['init'], value);
}

function bindingName(id: unknown): string | undefined {
  if (!isRecord(id) || !isBindingIdentifier(id) || typeof id['name'] !== 'string') {
    return undefined;
  }
  return id['name'];
}

function receiverName(parent: NodeRecord, value: NodeRecord): string | undefined {
  if (isMatchingDeclarator(parent, value)) return bindingName(parent['id']);
  return assignmentBindingName(parent, value);
}

function assignmentBindingName(parent: NodeRecord, value: NodeRecord): string | undefined {
  if (parent['type'] !== 'AssignmentExpression' || !sameNode(parent['right'], value)) {
    return undefined;
  }
  return bindingName(parent['left']);
}

function assignedName(parent: NodeRecord, value: NodeRecord, fallback: string): string {
  if (
    (parent['type'] === 'PropertyDefinition' || parent['type'] === 'Property') &&
    sameNode(parent['value'], value)
  ) {
    return keyTextOf(parent) ?? fallback;
  }
  if (
    parent['type'] !== 'AssignmentExpression' ||
    !sameNode(parent['right'], value) ||
    !isRecord(parent['left'])
  ) {
    return fallback;
  }
  const name = nameOf(parent['left']);
  return name !== '' ? name : fallback;
}

function outwardValue(call: NodeRecord): NodeRecord {
  let value = call;
  for (;;) {
    const parent = parentOf(value);
    if (parent === undefined || !passesMakerValue(parent, value)) return value;
    value = parent;
  }
}

function passesMakerValue(parent: NodeRecord, value: NodeRecord): boolean {
  if (MAKER_VALUE_WRAPPERS.has(String(parent['type']))) return true;
  if (
    (parent['type'] === 'AwaitExpression' || parent['type'] === 'YieldExpression') &&
    sameNode(parent['argument'], value)
  ) {
    return true;
  }
  if (parent['type'] !== 'CallExpression') return false;
  const args = nodesOf(parent['arguments']);
  return args.length === 1 && sameNode(args[0], value) && isAwaitedCall(parent);
}

function isAwaitedCall(call: NodeRecord): boolean {
  let awaitedValue = call;
  let awaited = parentOf(awaitedValue);
  while (
    awaited !== undefined &&
    ERASED_WRAPPERS.has(String(awaited['type'])) &&
    sameNode(awaited['expression'], awaitedValue)
  ) {
    awaitedValue = awaited;
    awaited = parentOf(awaitedValue);
  }
  return awaited?.['type'] === 'AwaitExpression' && sameNode(awaited['argument'], awaitedValue);
}

function boundHolder(call: NodeRecord, effectful: boolean): NodeRecord | undefined {
  const direct = effectful ? awaitedHolder(call) : variableHolder(call);
  return direct ?? delegatedInitializer(call);
}

function heldVariable(
  env: GateEnv,
  holder: NodeRecord,
  name: string,
  id: NodeRecord,
): GateVariable | string {
  if (holder['definite'] === true) return NO_CONST;
  const variable = variableOf(env, holder, name);
  if (variable === undefined) return NO_CONST;
  if (hasExtraWrite(variable, id)) return AS_VALUE;
  return variable;
}

function plainHolder(
  env: GateEnv,
  call: NodeRecord,
  holder: NodeRecord,
  id: NodeRecord,
  fallback: string,
): MakerHolder | GatePlan {
  const declaration = parentOf(holder);
  if (declaration === undefined) {
    return { kind: 'manual', name: makerName(call, fallback), reason: NO_CONST };
  }
  const name = String(id['name']);
  if (isExported(declaration)) return { kind: 'manual', name, reason: 'it is exported' };
  const variable = heldVariable(env, holder, name, id);
  if (typeof variable === 'string') return { kind: 'manual', name, reason: variable };
  return { holder, id, declaration, name, variable };
}

function manualConst(call: NodeRecord, fallback: string): GatePlan {
  return { kind: 'manual', name: makerName(call, fallback), reason: NO_CONST };
}

export function makerHolder(
  env: GateEnv,
  call: NodeRecord,
  effectful: boolean,
  fallback = 'latch',
): MakerHolder | GatePlan {
  const holder = boundHolder(call, effectful);
  const id = holder?.['id'];
  if (!isPlainConstHolder(holder, id) || !isRecord(id)) return manualConst(call, fallback);
  return plainHolder(env, call, holder, id, fallback);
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

function hasExtraWrite(variable: GateVariable, id: NodeRecord): boolean {
  return variable.references.some(
    (reference) => reference.isWrite() && !sameRange(reference.identifier, id),
  );
}

function rewriteHolder(env: GateEnv, call: NodeRecord, held: MakerHolder): GatePlan {
  const { id, name, variable } = held;
  const references = variable.references.filter(
    (reference) => !sameRange(reference.identifier, id),
  );
  const isPending = references.some((reference) => referenceInGenerator(env, reference));
  if (isPending) return { kind: 'pending', name };
  const edits: GateEdit[] = [];
  for (const reference of references) {
    const operation = referenceOperation(env, reference, name);
    if ('reason' in operation) return { kind: 'manual', name, reason: operation.reason };
    for (const candidate of operation.edits) addUniqueEdit(edits, candidate);
  }
  if (editsOverlap(edits, makerReplacementRange(call))) {
    return { kind: 'manual', name, reason: 'a use is nested in its initializer' };
  }
  const importPlan = gateImportPlan(env, call, name);
  if (importPlan.kind !== 'ready') return importPlan;
  edits.unshift(simpleMakerEdit(env, call, importPlan.local));
  edits.unshift(...importPlan.edits);
  return { kind: 'auto', name, edits };
}

export function editsOverlap(
  edits: readonly GateEdit[],
  initializer: readonly [number, number],
): boolean {
  const ranges = [initializer, ...edits.map((edit) => edit.range)];
  return ranges.some((left, index) =>
    ranges.some((right, other) => other > index && left[0] < right[1] && right[0] < left[1]),
  );
}

export function addUniqueEdit(edits: GateEdit[], candidate: GateEdit): void {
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

export type GateImportPlan =
  | { readonly kind: 'ready'; readonly local: string; readonly edits: readonly GateEdit[] }
  | Extract<GatePlan, { kind: 'pending-import' }>
  | Extract<GatePlan, { kind: 'manual' }>;

export function gateImportPlan(
  env: GateEnv,
  call: NodeRecord,
  name: string,
  factory = 'gate',
): GateImportPlan {
  const imported = importedGateLocals(env.sourceCode, factory);
  const [first] = imported;
  if (first === undefined) return addedImportPlan(env, name, factory);
  const scope = scopeAt(env.sourceCode, call);
  const visible = imported.find((local) => visibleGateImport(scope, local));
  return visible === undefined
    ? { kind: 'manual', name, reason: `the name \`${first}\` is hidden` }
    : { kind: 'ready', local: visible, edits: [] };
}

function addedImportPlan(env: GateEnv, name: string, factory: string): GateImportPlan {
  const local = freshGateLocal(env.sourceCode, factory);
  const specifier = local === factory ? factory : `${factory} as ${local}`;
  const declarations = nodesOf(env.sourceCode.ast.body).filter(
    (statement) => statement['type'] === 'ImportDeclaration',
  );
  const target = declarations.find((statement) => isMergeTarget(statement, SYNC_SOURCES, 'value'));
  const named = target === undefined ? undefined : nodesOf(target['specifiers']).at(-1);
  if (named !== undefined) {
    const end = rangeOf(named)[1];
    return { kind: 'ready', local, edits: [{ range: [end, end], text: `, ${specifier}` }] };
  }
  const style = styleForMaker(declarations);
  const last = declarations.at(-1);
  if (style === undefined || last === undefined) return { kind: 'pending-import', name, local };
  const end = rangeOf(last)[1];
  const source = sourceFor('@better-effect/sync', style);
  const text = `${lineEnding(env.sourceCode.text)}import { ${specifier} } from '${source}';`;
  return { kind: 'ready', local, edits: [{ range: [end, end], text }] };
}
