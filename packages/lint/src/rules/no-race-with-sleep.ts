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

function writeBetween(
  reference: ScopeVariable['references'][number],
  capturedAt: number,
  raceAt: number,
): boolean {
  if (!reference.isWrite() || !isRecord(reference.identifier)) return false;
  const [at] = rangeOf(reference.identifier);
  return at > capturedAt && at < raceAt;
}

function writtenBetween(variable: ScopeVariable, capture: NodeRecord, race: NodeRecord): boolean {
  const [, capturedAt] = rangeOf(capture);
  const [raceAt] = rangeOf(race);
  return variable.references.some((reference) => writeBetween(reference, capturedAt, raceAt));
}

function preservesCapture(
  argument: NodeRecord,
  capture: NodeRecord,
  race: NodeRecord,
  { sourceCode }: Context,
): boolean {
  const value = unwrapped(argument);
  if (value?.['type'] === 'Literal') return true;
  const name = value === undefined ? undefined : identifierName(value);
  if (name === undefined) return false;
  const variable = visibleVariable(scopeAt(sourceCode, value), name);
  return variable !== undefined && !writtenBetween(variable, capture, race);
}

function passedDelay(
  delay: NodeRecord,
  helper: NodeRecord,
  call: NodeRecord,
  race: NodeRecord,
  context: Context,
  capture: NodeRecord | undefined,
): Sleeper {
  const index = parameterIndexOf(delay, helper, context);
  if (index === -1) return { delay };
  const argument = argumentAt(call, index);
  if (argument === undefined) return { delay: undefined };
  if (capture !== undefined && !preservesCapture(argument, capture, race, context)) {
    return { delay: undefined };
  }
  return { delay: argument };
}

function helperSleeperOf(
  call: NodeRecord,
  race: NodeRecord,
  capture: NodeRecord | undefined,
  { context, core }: RuleFile,
): Sleeper | undefined {
  const helper = localBindingOf(context, call['callee'])?.value;
  if (helper === undefined || !isFunctionNode(helper)) return undefined;
  const built = onlyValueOf(helper);
  const delay = built === undefined ? undefined : delayOfBuild(built, core);
  return delay === undefined ? undefined : passedDelay(delay, helper, call, race, context, capture);
}

function sleeperOf(racer: NodeRecord, race: NodeRecord, file: RuleFile): Sleeper | undefined {
  const stored = localBindingOf(file.context, racer)?.value;
  const value = stored ?? unwrapped(racer);
  if (value?.['type'] !== 'CallExpression') return undefined;
  const inline = delayOfBuild(value, file.core);
  const captured = stored?.['type'] === 'CallExpression' ? stored : undefined;
  return inline === undefined ? helperSleeperOf(value, race, captured, file) : { delay: inline };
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

function elementContaining(elements: readonly NodeRecord[], name: unknown): NodeRecord | undefined {
  if (!isRecord(name)) return undefined;
  return elements.find((element) => isInside(name, element));
}

function patternElements(pattern: NodeRecord): readonly NodeRecord[] {
  if (pattern['type'] === 'ArrayPattern') return nodesOf(pattern['elements']);
  if (pattern['type'] === 'ObjectPattern') return nodesOf(pattern['properties']);
  return [];
}

function patternUnread(pattern: unknown, name: unknown, readAt: number): boolean {
  if (!isRecord(pattern) || pattern['type'] === 'Identifier') return false;
  const element = elementContaining(patternElements(pattern), name);
  return element !== undefined && readAt < rangeOf(element)[1];
}

function variableUnread(declarator: NodeRecord, name: unknown, race: NodeRecord): boolean {
  if (executionBarrier(declarator) !== executionBarrier(race)) return false;
  const [readAt] = rangeOf(race);
  const [start, end] = rangeOf(declarator);
  if (readAt >= end) return false;
  if (readAt < start) return true;
  const init = declarator['init'];
  if (isRecord(init) && isInside(race, init)) return true;
  return patternUnread(declarator['id'], name, readAt);
}

function parameterUnread(fn: NodeRecord, name: unknown, race: NodeRecord): boolean {
  if (!runsDuring(fn, race)) return false;
  const element = elementContaining(nodesOf(fn['params']), name);
  return element !== undefined && rangeOf(race)[0] < rangeOf(element)[1];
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

function isPortable(delay: NodeRecord, race: NodeRecord, { sourceCode }: Context): boolean {
  return [delay, ...descendantNodes(delay)].every((node) => {
    if (!PORTABLE_NODES.has(String(node['type']))) return false;
    const name = identifierName(node);
    if (name === undefined || isMemberPropertyName(node, parentOf(node))) return true;
    const here = visibleVariable(scopeAt(sourceCode, race), name);
    if (here !== visibleVariable(scopeAt(sourceCode, node), name)) return false;
    return !isReadTooEarly(here, race);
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

function checkRace(call: NodeRecord, file: RuleFile): void {
  const racers = racersOf(call);
  if (racers === undefined) return;
  const [first, second] = racers;
  const left = sleeperOf(first, call, file);
  const right = sleeperOf(second, call, file);
  const delay = (left ?? right)?.delay;
  if ((left === undefined) === (right === undefined) || delay === undefined) return;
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
