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
import { replacesMember, writtenApartFromDeclaration } from '../kit/core-callee.ts';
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
import { declaredVariablesAt, listOf, scopeAt, visibleVariable } from '../kit/node-guards.ts';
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

function numericBinding(
  value: NodeRecord,
  context: Context,
  reading: ReadonlySet<ScopeVariable>,
): boolean {
  const name = identifierName(value);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(context.sourceCode, value), name);
  if (variable === undefined || reading.has(variable)) return false;
  const next = new Set([...reading, variable]);
  return (
    isNeverReassigned(value, context) &&
    variable.defs.some(
      (definition) =>
        isRecord(definition.node) && numericPrimitive(definition.node.init, context, next),
    )
  );
}

function numericOperation(
  value: NodeRecord,
  context: Context,
  reading: ReadonlySet<ScopeVariable>,
): boolean {
  const operator = String(value['operator']);
  if (value['type'] === 'UnaryExpression') {
    return UNARY_ARITHMETIC.has(operator) && numericPrimitive(value['argument'], context, reading);
  }
  return (
    value['type'] === 'BinaryExpression' &&
    BINARY_ARITHMETIC.has(operator) &&
    numericPrimitive(value['left'], context, reading) &&
    numericPrimitive(value['right'], context, reading)
  );
}

function numericPrimitive(
  node: unknown,
  context: Context,
  reading: ReadonlySet<ScopeVariable>,
): boolean {
  const value = unwrapped(node);
  if (value?.['type'] === 'Literal') {
    return typeof value['value'] === 'number' || typeof value['value'] === 'bigint';
  }
  return value?.['type'] === 'Identifier'
    ? numericBinding(value, context, reading)
    : value !== undefined && numericOperation(value, context, reading);
}

function replayableCapture(argument: unknown, context: Context): boolean {
  const value = unwrapped(argument);
  if (value === undefined) return false;
  if (value['type'] === 'Literal') return true;
  if (value['type'] === 'Identifier') {
    const name = identifierName(value);
    if (name === undefined) return false;
    return visibleVariable(scopeAt(context.sourceCode, value), name) !== undefined;
  }
  return numericPrimitive(value, context, new Set());
}

function memberName(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (!isRecord(property)) return undefined;
  if (member['computed'] !== true) return identifierName(property);
  return property['type'] === 'Literal' ? String(property['value']) : undefined;
}

function isKeptMember(member: NodeRecord, { sourceCode }: Context): boolean {
  const object = member['object'];
  if (!isRecord(object)) return false;
  const name = identifierName(object);
  if (name === undefined) return true;
  const variable = visibleVariable(scopeAt(sourceCode, object), name);
  if (variable === undefined) return true;
  const property = memberName(member);
  return property !== undefined && !replacesMember(variable, property);
}

function passedDelay(
  delay: NodeRecord,
  helper: NodeRecord,
  call: NodeRecord,
  stored: boolean,
  context: Context,
): Sleeper {
  const index = parameterIndexOf(delay, helper, context);
  if (index === -1) return { delay };
  const argument = argumentAt(call, index);
  if (argument === undefined || !isNeverReassigned(delay, context)) return { delay: undefined };
  if (!stored) return { delay: argument, directHelperCall: true };
  return { delay: replayableCapture(argument, context) ? argument : undefined };
}

function helperSleeperOf(
  call: NodeRecord,
  stored: boolean,
  { context, core }: RuleFile,
): Sleeper | undefined {
  const helper = localBindingOf(context, call['callee'])?.value;
  if (helper === undefined || !isFunctionNode(helper)) return undefined;
  const built = onlyValueOf(helper);
  const delay = built === undefined ? undefined : delayOfBuild(built, core);
  return delay === undefined ? undefined : passedDelay(delay, helper, call, stored, context);
}

function sleeperOf(racer: NodeRecord, file: RuleFile): Sleeper | undefined {
  const binding = localBindingOf(file.context, racer)?.value;
  const value = binding ?? unwrapped(racer);
  if (value?.['type'] !== 'CallExpression') return undefined;
  const inline = delayOfBuild(value, file.core);
  return inline === undefined
    ? helperSleeperOf(value, binding !== undefined, file)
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

function leavesImmediately(fn: NodeRecord): boolean {
  return isCalleeOf(fn, 'CallExpression') || constructedImmediately(fn);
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

function outermostFunctionApart(declaration: NodeRecord, race: NodeRecord): NodeRecord | undefined {
  let found: NodeRecord | undefined;
  let current = enclosingFunction(race);
  while (current !== undefined && !isInside(declaration, current)) {
    found = current;
    current = enclosingFunction(current);
  }
  return found;
}

function holderOfName(fn: NodeRecord): NodeRecord | undefined {
  if (fn['type'] === 'FunctionDeclaration') return fn;
  const holder = parentOf(fn);
  if (holder?.['type'] !== 'VariableDeclarator' || holder['init'] !== fn) return undefined;
  return parentOf(holder)?.['kind'] === 'const' ? holder : undefined;
}

function isCalledOnlyAfter(fn: NodeRecord, end: number, { sourceCode }: Context): boolean {
  const holder = holderOfName(fn);
  const name = identifierName(holder?.['id']);
  if (holder === undefined || name === undefined) return false;
  const variable = declaredVariablesAt(sourceCode, holder).find((found) => found.name === name);
  if (variable === undefined) return false;
  return variable.references.every(
    (reference) =>
      !reference.isRead() ||
      (isRecord(reference.identifier) && rangeOf(reference.identifier)[0] >= end),
  );
}

function outsideUnread(declaration: NodeRecord, race: NodeRecord, context: Context): boolean {
  const [start, end] = rangeOf(declaration);
  const later = rangeOf(race)[0] < start;
  const fn = outermostFunctionApart(declaration, race);
  if (fn === undefined) return later;
  if (!later && fn['type'] !== 'FunctionDeclaration') return false;
  return !isCalledOnlyAfter(fn, end, context);
}

function ownVariableUnread(declarator: NodeRecord, name: unknown, race: NodeRecord): boolean {
  if (executionBarrier(declarator) !== executionBarrier(race)) return false;
  const init = declarator['init'];
  if (isRecord(init) && isInside(race, init)) return true;
  return boundAfter(nodesOf([declarator['id']]), name, race);
}

function parameterUnread(fn: NodeRecord, name: unknown, race: NodeRecord): boolean {
  return runsDuring(fn, race) && boundAfter(nodesOf(fn['params']), name, race);
}

function bindingUnread(
  definition: ScopeVariable['defs'][number],
  race: NodeRecord,
  context: Context,
): boolean {
  const node: unknown = definition.node;
  if (!isRecord(node)) return false;
  if (definition.type === 'Parameter') return parameterUnread(node, definition.name, race);
  if (!LATE_DEFINITIONS.has(definition.type)) return false;
  if (!isInside(race, node)) return outsideUnread(node, race, context);
  if (definition.type === 'Variable') return ownVariableUnread(node, definition.name, race);
  return executionBarrier(node) === executionBarrier(race);
}

function isReadTooEarly(
  variable: ScopeVariable | undefined,
  race: NodeRecord,
  context: Context,
): boolean {
  return (variable?.defs ?? []).some((definition) => bindingUnread(definition, race, context));
}

function isPortableName(node: NodeRecord, race: NodeRecord, context: Context): boolean {
  const { sourceCode } = context;
  const name = identifierName(node);
  if (name === undefined || isMemberPropertyName(node, parentOf(node))) return true;
  const here = visibleVariable(scopeAt(sourceCode, race), name);
  if (here !== visibleVariable(scopeAt(sourceCode, node), name)) return false;
  if (here !== undefined && writtenApartFromDeclaration(here)) return false;
  return !isReadTooEarly(here, race, context);
}

function isPortable(delay: NodeRecord, race: NodeRecord, context: Context): boolean {
  return [delay, ...descendantNodes(delay)].every((node) => {
    if (!PORTABLE_NODES.has(String(node['type']))) return false;
    if (node['type'] === 'MemberExpression') return isKeptMember(node, context);
    return isPortableName(node, race, context);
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

function dependsOnOrder(delay: NodeRecord): boolean {
  return [delay, ...descendantNodes(delay)].some(
    (node) => node['type'] === 'CallExpression' || node['type'] === 'MemberExpression',
  );
}

function invalidMovedWork(
  left: Sleeper | undefined,
  delay: NodeRecord,
  work: NodeRecord,
  context: Context,
): boolean {
  return (
    left?.directHelperCall === true && dependsOnOrder(delay) && !stableWorkIdentifier(work, context)
  );
}

function checkRace(call: NodeRecord, file: RuleFile): void {
  const racers = racersOf(call);
  if (racers === undefined) return;
  const [first, second] = racers;
  const left = sleeperOf(first, file);
  const right = sleeperOf(second, file);
  const delay = (left ?? right)?.delay;
  if ((left === undefined) === (right === undefined) || delay === undefined) return;
  if (invalidMovedWork(left, delay, second, file.context)) return;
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
