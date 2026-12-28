import type { Context, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  descendantNodes,
  identifierName,
  isInside,
  isMemberPropertyName,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { writtenApartFromDeclaration } from '../kit/core-callee.ts';
import type { ScopeVariable } from '../kit/core-callee.ts';
import {
  accessOfParam,
  createCoreImports,
  enclosingFunction,
  isContextCallee,
  isFunctionNode,
} from '../kit/core-ops.ts';
import type { CoreImports } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { localBindingOf, unwrapped } from '../kit/local-binding.ts';
import { listOf, scopeAt, visibleVariable } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

const RACE_EXPORT = 'race';
const OP_EXPORT = 'op';
const SLEEP_MEMBER = 'sleep';
const RACER_COUNT = 2;
const PORTABLE_NODES: ReadonlySet<string> = new Set([
  'BinaryExpression',
  'CallExpression',
  'Identifier',
  'Literal',
  'MemberExpression',
  'UnaryExpression',
]);
const UNARY_ARITHMETIC: ReadonlySet<string> = new Set(['+', '-', '~']);
const BINARY_ARITHMETIC: ReadonlySet<string> = new Set([
  '%',
  '&',
  '*',
  '**',
  '+',
  '-',
  '/',
  '<<',
  '>>',
  '>>>',
  '^',
  '|',
]);
const LATE_DEFINITIONS: ReadonlySet<string> = new Set(['ClassName', 'TSEnumName', 'Variable']);
const CALLEE_WRAPPERS: ReadonlySet<string> = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSInstantiationExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

interface RuleFile {
  readonly context: Context;
  readonly core: CoreImports;
}

interface Sleeper {
  readonly delay: NodeRecord | undefined;
  readonly directHelperCall?: boolean;
}

function valueOfOnly(statements: readonly NodeRecord[]): NodeRecord | undefined {
  const [only, ...others] = statements;
  if (only === undefined || others.length > 0) return undefined;
  const value = only['type'] === 'ReturnStatement' ? only['argument'] : awaitedIn(only);
  return isRecord(value) ? value : undefined;
}

function onlyValueOf(fn: NodeRecord): NodeRecord | undefined {
  const [body] = nodesOf([fn['body']]);
  return body?.['type'] === 'BlockStatement' ? valueOfOnly(nodesOf(body['body'])) : body;
}

function awaitedIn(statement: NodeRecord): unknown {
  const expression = statement['expression'];
  return isRecord(expression) && expression['type'] === 'AwaitExpression' ? expression : undefined;
}

function runtimeParameters(fn: NodeRecord): readonly NodeRecord[] {
  const params = nodesOf(fn['params']);
  return identifierName(params[0]) === 'this' ? params.slice(1) : params;
}

function sleepDelayIn(body: NodeRecord): NodeRecord | undefined {
  const access = accessOfParam(runtimeParameters(body)[0], SLEEP_MEMBER);
  const value = onlyValueOf(body);
  const call = value?.['type'] === 'AwaitExpression' ? value['argument'] : value;
  if (access === undefined || !isRecord(call) || call['type'] !== 'CallExpression')
    return undefined;
  if (!isContextCallee(call['callee'], access, SLEEP_MEMBER)) return undefined;
  const args = nodesOf(call['arguments']);
  return args.length === 1 && args[0]?.['type'] !== 'SpreadElement' ? args[0] : undefined;
}

function delayOfBuild(node: NodeRecord, core: CoreImports): NodeRecord | undefined {
  const factory = node['callee'];
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return undefined;
  if (!core.isImported(factory['callee'], OP_EXPORT)) return undefined;
  const [body] = nodesOf(node['arguments']);
  return body !== undefined && isFunctionNode(body) ? sleepDelayIn(body) : undefined;
}

function plainParameter(param: NodeRecord, name: string): boolean {
  return param['type'] === 'Identifier' && param['name'] === name;
}

function parameterIndexOf(delay: NodeRecord, helper: NodeRecord, { sourceCode }: Context): number {
  const name = identifierName(delay);
  if (name === undefined) return -1;
  const here = visibleVariable(scopeAt(sourceCode, delay), name);
  if (here !== visibleVariable(scopeAt(sourceCode, helper), name)) return -1;
  return runtimeParameters(helper).findIndex((param) => plainParameter(param, name));
}

function argumentAt(call: NodeRecord, index: number): NodeRecord | undefined {
  const passed = nodesOf(call['arguments']).slice(0, index + 1);
  if (passed.some((argument) => argument['type'] === 'SpreadElement')) return undefined;
  return passed[index];
}

function isNeverReassigned(node: NodeRecord, { sourceCode }: Context): boolean {
  const name = identifierName(node);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(sourceCode, node), name);
  return variable !== undefined && !writtenApartFromDeclaration(variable);
}

function hasWriteBetween(variable: ScopeVariable, from: NodeRecord, to: NodeRecord): boolean {
  const start = rangeOf(from)[1];
  const end = rangeOf(to)[0];
  return variable.references.some((reference) => {
    if (!reference.isWrite() || !isRecord(reference.identifier)) return false;
    const [writeAt] = rangeOf(reference.identifier);
    return start < writeAt && writeAt < end;
  });
}

function numericBinding(value: NodeRecord, context: Context): boolean {
  const name = identifierName(value);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(context.sourceCode, value), name);
  return (
    variable !== undefined &&
    isNeverReassigned(value, context) &&
    variable.defs.some(
      (definition) => isRecord(definition.node) && numericPrimitive(definition.node.init, context),
    )
  );
}

function numericOperation(value: NodeRecord, context: Context): boolean {
  const operator = String(value['operator']);
  if (value['type'] === 'UnaryExpression') {
    return UNARY_ARITHMETIC.has(operator) && numericPrimitive(value['argument'], context);
  }
  return (
    value['type'] === 'BinaryExpression' &&
    BINARY_ARITHMETIC.has(operator) &&
    numericPrimitive(value['left'], context) &&
    numericPrimitive(value['right'], context)
  );
}

function numericPrimitive(node: unknown, context: Context): boolean {
  const value = unwrapped(node);
  if (value?.['type'] === 'Literal') {
    return typeof value['value'] === 'number' || typeof value['value'] === 'bigint';
  }
  return value?.['type'] === 'Identifier'
    ? numericBinding(value, context)
    : value !== undefined && numericOperation(value, context);
}

function replayableCapture(argument: unknown, race: NodeRecord, context: Context): boolean {
  const value = unwrapped(argument);
  if (value === undefined) return false;
  if (value['type'] === 'Literal') return true;
  if (value['type'] === 'Identifier') {
    const name = identifierName(value);
    if (name === undefined) return false;
    const variable = visibleVariable(scopeAt(context.sourceCode, value), name);
    return variable !== undefined && !hasWriteBetween(variable, value, race);
  }
  if (value['type'] === 'UnaryExpression' || value['type'] === 'BinaryExpression') {
    return numericPrimitive(value, context) && preservesCapture(value, context);
  }
  return false;
}

function memberWriteAfter(
  node: NodeRecord,
  member: NodeRecord,
  variable: ScopeVariable,
  race: NodeRecord,
  context: Context,
): boolean {
  const name = identifierName(node);
  if (name === undefined) return false;
  const property = member['property'];
  const propertyName = isRecord(property)
    ? (identifierName(property) ?? String(property['value']))
    : '';
  const after = rangeOf(race)[1];
  return descendantNodes(asRecord(context.sourceCode.ast)).some((candidate) =>
    memberWriteMatches(candidate, name, propertyName, member, variable, after, context),
  );
}

function memberMatches(
  candidate: NodeRecord,
  name: string,
  propertyName: string,
  member: NodeRecord,
  variable: ScopeVariable,
  context: Context,
): boolean {
  if (candidate['type'] !== 'MemberExpression' || candidate['computed'] !== member['computed'])
    return false;
  const object = candidate['object'];
  const property = candidate['property'];
  if (!isRecord(object) || identifierName(object) !== name || !isRecord(property)) return false;
  if (visibleVariable(scopeAt(context.sourceCode, object), name) !== variable) return false;
  return (identifierName(property) ?? String(property['value'])) === propertyName;
}

function memberAssignedAfter(candidate: NodeRecord, after: number): boolean {
  const parent = parentOf(candidate);
  return (
    ((parent?.['type'] === 'AssignmentExpression' && parent['left'] === candidate) ||
      (parent?.['type'] === 'UpdateExpression' && parent['argument'] === candidate)) &&
    rangeOf(candidate)[0] > after
  );
}

function memberWriteMatches(
  candidate: NodeRecord,
  name: string,
  propertyName: string,
  member: NodeRecord,
  variable: ScopeVariable,
  after: number,
  context: Context,
): boolean {
  return (
    memberMatches(candidate, name, propertyName, member, variable, context) &&
    memberAssignedAfter(candidate, after)
  );
}

function writesAfter(node: NodeRecord, race: NodeRecord, context: Context): boolean {
  const name = identifierName(node);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(context.sourceCode, node), name);
  if (variable === undefined) return false;
  const after = rangeOf(race)[1];
  if (
    variable.references.some((reference) => {
      if (!reference.isWrite() || !isRecord(reference.identifier)) return false;
      return rangeOf(reference.identifier)[0] > after;
    })
  )
    return true;
  const member = parentOf(node);
  return member?.['type'] === 'MemberExpression' && member['object'] === node
    ? memberWriteAfter(node, member, variable, race, context)
    : false;
}

function stableAfterRace(delay: NodeRecord, race: NodeRecord, context: Context): boolean {
  return [delay, ...descendantNodes(delay)].every((node) => {
    if (node['type'] !== 'Identifier' || isMemberPropertyName(node, parentOf(node))) return true;
    return !writesAfter(node, race, context);
  });
}

function preservesCapture(argument: unknown, context: Context): boolean {
  const value = unwrapped(argument);
  if (value === undefined) return false;
  const operator = String(value['operator']);
  switch (value['type']) {
    case 'Literal':
      return true;
    case 'UnaryExpression':
      return UNARY_ARITHMETIC.has(operator) && preservesCapture(value['argument'], context);
    case 'BinaryExpression':
      return (
        BINARY_ARITHMETIC.has(operator) &&
        preservesCapture(value['left'], context) &&
        preservesCapture(value['right'], context)
      );
    default:
      return isNeverReassigned(value, context);
  }
}

function passedDelay(
  delay: NodeRecord,
  helper: NodeRecord,
  call: NodeRecord,
  race: NodeRecord,
  stored: boolean,
  context: Context,
): Sleeper {
  const index = parameterIndexOf(delay, helper, context);
  if (index === -1) return { delay };
  const argument = argumentAt(call, index);
  if (argument === undefined) return { delay: undefined };
  if (!stored) return { delay: argument, directHelperCall: true };
  const kept = isNeverReassigned(delay, context) && replayableCapture(argument, race, context);
  return { delay: kept ? argument : undefined };
}

function helperSleeperOf(
  call: NodeRecord,
  race: NodeRecord,
  stored: boolean,
  { context, core }: RuleFile,
): Sleeper | undefined {
  const helper = localBindingOf(context, call['callee'])?.value;
  if (helper === undefined || !isFunctionNode(helper)) return undefined;
  const built = onlyValueOf(helper);
  const delay = built === undefined ? undefined : delayOfBuild(built, core);
  return delay === undefined ? undefined : passedDelay(delay, helper, call, race, stored, context);
}

function sleeperOf(racer: NodeRecord, race: NodeRecord, file: RuleFile): Sleeper | undefined {
  const binding = localBindingOf(file.context, racer)?.value;
  const value = binding ?? unwrapped(racer);
  if (value?.['type'] !== 'CallExpression') return undefined;
  const inline = delayOfBuild(value, file.core);
  return inline === undefined
    ? helperSleeperOf(value, race, binding !== undefined, file)
    : { delay: inline };
}

function isCalleeOf(node: NodeRecord, kind: string): boolean {
  let current = node;
  let parent = parentOf(current);
  while (parent !== undefined && CALLEE_WRAPPERS.has(String(parent['type']))) {
    current = parent;
    parent = parentOf(current);
  }
  return parent?.['type'] === kind && parent['callee'] === current;
}

function constructedImmediately(fn: NodeRecord): boolean {
  const method = parentOf(fn);
  if (method === undefined) return false;
  if (method['kind'] !== 'constructor' || method['value'] !== fn) return false;
  const body = parentOf(method);
  if (body?.['type'] !== 'ClassBody') return false;
  const klass = parentOf(body);
  return klass !== undefined && isCalleeOf(klass, 'NewExpression');
}

function methodCallOf(fn: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(fn);
  if (parent?.['type'] !== 'MemberExpression' || parent['object'] !== fn) return undefined;
  const call = parentOf(parent);
  return call?.['type'] === 'CallExpression' && call['callee'] === parent ? call : undefined;
}

function isSynchronousCallback(fn: NodeRecord, call: NodeRecord): boolean {
  const parent = parentOf(fn);
  const callee = call['callee'];
  if (parent?.['type'] !== 'CallExpression' || parent !== call || !isRecord(callee)) return false;
  const method = identifierName(callee['property']);
  return (
    ['every', 'filter', 'find', 'flatMap', 'forEach', 'map', 'reduce', 'some'].includes(
      String(method),
    ) && nodesOf(call['arguments']).some((argument) => isInside(fn, argument))
  );
}

function leavesImmediately(fn: NodeRecord): boolean {
  if (isCalleeOf(fn, 'CallExpression') || constructedImmediately(fn)) return true;
  const call = methodCallOf(fn);
  const method = identifierName(parentOf(fn)?.['property']);
  return (
    (call !== undefined && (method === 'call' || method === 'apply')) ||
    (call !== undefined && isSynchronousCallback(fn, call))
  );
}

function executionBarrier(node: NodeRecord): NodeRecord | undefined {
  let current = enclosingFunction(node);
  while (current !== undefined && leavesImmediately(current)) {
    current = enclosingFunction(current);
  }
  return current;
}

function runsDuring(fn: NodeRecord, race: NodeRecord): boolean {
  let current = enclosingFunction(race);
  while (current !== undefined && current !== fn && leavesImmediately(current)) {
    current = enclosingFunction(current);
  }
  return current === fn;
}

function patternParts(pattern: NodeRecord): readonly NodeRecord[] {
  return [
    ...nodesOf([pattern['left'], pattern['value'], pattern['argument'], pattern['parameter']]),
    ...nodesOf(pattern['elements']),
    ...nodesOf(pattern['properties']),
  ];
}

function boundAfter(parts: readonly NodeRecord[], name: unknown, race: NodeRecord): boolean {
  if (!isRecord(name)) return false;
  const holder = parts.find((part) => isInside(name, part));
  if (holder === undefined) return false;
  if (!isInside(race, holder)) return rangeOf(race)[0] < rangeOf(holder)[0];
  const fallback = holder['type'] === 'AssignmentPattern' ? holder['right'] : undefined;
  if (isRecord(fallback) && isInside(race, fallback)) return true;
  return boundAfter(patternParts(holder), name, race);
}

function variableUnread(declarator: NodeRecord, name: unknown, race: NodeRecord): boolean {
  if (executionBarrier(declarator) !== executionBarrier(race)) return false;
  const [readAt] = rangeOf(race);
  const [start, end] = rangeOf(declarator);
  if (readAt >= end) return false;
  if (readAt < start) return true;
  const init = declarator['init'];
  if (isRecord(init) && isInside(race, init)) return true;
  return boundAfter(nodesOf([declarator['id']]), name, race);
}

function parameterUnread(fn: NodeRecord, name: unknown, race: NodeRecord): boolean {
  return runsDuring(fn, race) && boundAfter(nodesOf(fn['params']), name, race);
}

function legacyUnread(node: NodeRecord, race: NodeRecord): boolean {
  if (executionBarrier(node) !== executionBarrier(race)) return false;
  return rangeOf(node)[1] > rangeOf(race)[0];
}

function bindingUnread(definition: ScopeVariable['defs'][number], race: NodeRecord): boolean {
  const node: unknown = definition.node;
  if (!isRecord(node)) return false;
  if (definition.type === 'Parameter') return parameterUnread(node, definition.name, race);
  if (definition.type === 'Variable') return variableUnread(node, definition.name, race);
  if (!LATE_DEFINITIONS.has(definition.type)) return false;
  return legacyUnread(node, race);
}

function isReadTooEarly(variable: ScopeVariable | undefined, race: NodeRecord): boolean {
  return (variable?.defs ?? []).some((definition) => bindingUnread(definition, race));
}

function invocationOf(identifier: NodeRecord): NodeRecord | undefined {
  const direct = parentOf(identifier);
  const member =
    direct?.['type'] === 'MemberExpression' && direct['object'] === identifier ? direct : undefined;
  const invocation = member === undefined ? direct : parentOf(member);
  return invocation?.['type'] === 'CallExpression' &&
    (invocation['callee'] === identifier || invocation['callee'] === member)
    ? invocation
    : undefined;
}

function callReferenceBefore(
  reference: ScopeVariable['references'][number],
  definition: ScopeVariable['defs'][number],
): boolean {
  if (!reference.isRead() || !isRecord(reference.identifier)) return false;
  const invocation = invocationOf(reference.identifier);
  return invocation !== undefined && bindingUnread(definition, invocation);
}

function functionCallBefore(
  fn: NodeRecord,
  definition: ScopeVariable['defs'][number],
  context: Context,
): boolean {
  const parent = parentOf(fn);
  const id = fn['id'] ?? (parent?.['type'] === 'VariableDeclarator' ? parent['id'] : undefined);
  const name = identifierName(id);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(context.sourceCode, fn), name);
  return (variable?.references ?? []).some((reference) =>
    callReferenceBefore(reference, definition),
  );
}

function earlyLocalCall(
  variable: ScopeVariable | undefined,
  race: NodeRecord,
  context: Context,
): boolean {
  const fn = enclosingFunction(race);
  if (fn === undefined || variable === undefined) return false;
  return variable.defs.some((definition) => {
    return isRecord(definition.node) && functionCallBefore(fn, definition, context);
  });
}

function isPortable(delay: NodeRecord, race: NodeRecord, context: Context): boolean {
  const { sourceCode } = context;
  if (!stableAfterRace(delay, race, context)) return false;
  return [delay, ...descendantNodes(delay)].every((node) => {
    if (!PORTABLE_NODES.has(String(node['type']))) return false;
    const name = identifierName(node);
    if (name === undefined || isMemberPropertyName(node, parentOf(node))) return true;
    const here = visibleVariable(scopeAt(sourceCode, race), name);
    if (here !== visibleVariable(scopeAt(sourceCode, node), name)) return false;
    return !isReadTooEarly(here, race) && !earlyLocalCall(here, race, context);
  });
}

function racersOf(call: NodeRecord): readonly [NodeRecord, NodeRecord] | undefined {
  const [list] = nodesOf(call['arguments']);
  if (list?.['type'] !== 'ArrayExpression') return undefined;
  const racers = nodesOf(list['elements']).filter((node) => node['type'] !== 'SpreadElement');
  const [first, second] = racers;
  if (listOf(list['elements']).length !== RACER_COUNT) return undefined;
  return first === undefined || second === undefined ? undefined : [first, second];
}

function argumentText(node: NodeRecord, { sourceCode }: Context): string {
  const text = sourceCode.getText(asNode(node));
  return node['type'] === 'SequenceExpression' ? `(${text})` : text;
}

function stableWorkIdentifier(node: NodeRecord, context: Context): boolean {
  return node['type'] === 'Identifier' && isNeverReassigned(node, context);
}

function invalidMovedWork(left: Sleeper | undefined, work: NodeRecord, context: Context): boolean {
  return left?.directHelperCall === true && !stableWorkIdentifier(work, context);
}

function checkRace(call: NodeRecord, file: RuleFile): void {
  const racers = racersOf(call);
  if (racers === undefined) return;
  const [first, second] = racers;
  const left = sleeperOf(first, call, file);
  const right = sleeperOf(second, call, file);
  const delay = (left ?? right)?.delay;
  if ((left === undefined) === (right === undefined) || delay === undefined) return;
  if (invalidMovedWork(left, second, file.context)) return;
  if (!isPortable(delay, call, file.context)) return;
  const { sourceCode } = file.context;
  const work = argumentText(left === undefined ? first : second, file.context);
  const race = sourceCode.getText(asNode(call));
  const replacement = `timeout(${work}, ${sourceCode.getText(asNode(delay))})`;
  file.context.report({
    node: asNode(call),
    messageId: 'raceWithSleep',
    data: { race, replacement },
  });
}

function createRaceWithSleep(context: Context) {
  const core = createCoreImports(context);
  const file: RuleFile = { context, core };
  return {
    Program(program: Node): void {
      core.read(program);
    },
    CallExpression(node: Node): void {
      const call = asRecord(node);
      if (core.isImported(call['callee'], RACE_EXPORT)) checkRace(call, file);
    },
  };
}

export const noRaceWithSleepRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-race-with-sleep',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a core `race` between an op and an op that only sleeps.' },
      messages: messagesOf('no-race-with-sleep'),
    },
    defaultOptions: [],
    createOnce: createRaceWithSleep,
  }),
);
