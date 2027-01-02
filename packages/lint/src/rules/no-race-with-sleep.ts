import type { Context, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  descendantNodes,
  identifierName,
  isRecord,
  nodesOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { writtenApartFromDeclaration } from '../kit/core-callee.ts';
import {
  accessOfParam,
  createCoreImports,
  isContextCallee,
  isFunctionNode,
} from '../kit/core-ops.ts';
import type { CoreImports } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { localBindingOf, nodeKey, unwrapped } from '../kit/local-binding.ts';
import { listOf, scopeAt, visibleVariable } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

const RACE_EXPORT = 'race';
const OP_EXPORT = 'op';
const SLEEP_MEMBER = 'sleep';
const RACER_COUNT = 2;
const UNNAMED_DELAY = '…';

interface RuleFile {
  readonly context: Context;
  readonly core: CoreImports;
}

function boundValueOf(node: unknown, context: Context): NodeRecord | undefined {
  const seen = new Set<string>();
  let value = unwrapped(node);
  while (value?.['type'] === 'Identifier' && !seen.has(nodeKey(value))) {
    seen.add(nodeKey(value));
    value = localBindingOf(context, value)?.value;
  }
  return value;
}

function awaitedIn(statement: NodeRecord): unknown {
  const expression = statement['expression'];
  return isRecord(expression) && expression['type'] === 'AwaitExpression' ? expression : undefined;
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

function runtimeParameters(fn: NodeRecord): readonly NodeRecord[] {
  const params = nodesOf(fn['params']);
  return identifierName(params[0]) === 'this' ? params.slice(1) : params;
}

function isNumberLiteral(node: NodeRecord): boolean {
  return node['type'] === 'Literal' && typeof node['value'] === 'number';
}

function waitsFirst(delay: NodeRecord): boolean {
  return [delay, ...descendantNodes(delay)].some((node) => node['type'] === 'AwaitExpression');
}

function onlyArgumentOf(call: NodeRecord): NodeRecord | undefined {
  const [only, ...others] = nodesOf(call['arguments']);
  if (only === undefined || others.length > 0) return undefined;
  return only['type'] === 'SpreadElement' || waitsFirst(only) ? undefined : only;
}

function sleepDelayIn(body: NodeRecord): NodeRecord | undefined {
  const access = accessOfParam(runtimeParameters(body)[0], SLEEP_MEMBER);
  const value = onlyValueOf(body);
  const call = value?.['type'] === 'AwaitExpression' ? value['argument'] : value;
  if (access === undefined || !isRecord(call) || call['type'] !== 'CallExpression')
    return undefined;
  return isContextCallee(call['callee'], access, SLEEP_MEMBER) ? onlyArgumentOf(call) : undefined;
}

function delayOfBuild(node: NodeRecord, core: CoreImports): NodeRecord | undefined {
  const factory = node['callee'];
  if (!isRecord(factory) || factory['type'] !== 'CallExpression') return undefined;
  if (!core.isImported(factory['callee'], OP_EXPORT)) return undefined;
  const [body] = nodesOf(node['arguments']);
  return body !== undefined && isFunctionNode(body) ? sleepDelayIn(body) : undefined;
}

function parameterIndexOf(delay: NodeRecord, helper: NodeRecord, { sourceCode }: Context): number {
  const name = identifierName(delay);
  if (name === undefined) return -1;
  const variable = visibleVariable(scopeAt(sourceCode, delay), name);
  if (variable === undefined || writtenApartFromDeclaration(variable)) return -1;
  if (variable !== visibleVariable(scopeAt(sourceCode, helper), name)) return -1;
  return runtimeParameters(helper).findIndex((param) => identifierName(param) === name);
}

function passedNumber(call: NodeRecord, index: number): NodeRecord | undefined {
  const passed = nodesOf(call['arguments']).slice(0, index + 1);
  if (passed.some((argument) => argument['type'] === 'SpreadElement')) return undefined;
  const argument = passed[index];
  return argument !== undefined && isNumberLiteral(argument) ? argument : undefined;
}

function delayOfHelperCall(call: NodeRecord, { context, core }: RuleFile): NodeRecord | undefined {
  const helper = boundValueOf(call['callee'], context);
  if (helper === undefined || !isFunctionNode(helper)) return undefined;
  const built = onlyValueOf(helper);
  const delay = built === undefined ? undefined : delayOfBuild(built, core);
  if (delay === undefined) return undefined;
  return passedNumber(call, parameterIndexOf(delay, helper, context)) ?? delay;
}

function sleeperDelayOf(racer: NodeRecord, file: RuleFile): NodeRecord | undefined {
  const value = boundValueOf(racer, file.context);
  if (value?.['type'] !== 'CallExpression') return undefined;
  return delayOfBuild(value, file.core) ?? delayOfHelperCall(value, file);
}

function racersOf(call: NodeRecord): readonly [NodeRecord, NodeRecord] | undefined {
  const [list] = nodesOf(call['arguments']);
  if (list?.['type'] !== 'ArrayExpression') return undefined;
  const racers = nodesOf(list['elements']).filter((node) => node['type'] !== 'SpreadElement');
  const [first, second] = racers;
  if (listOf(list['elements']).length !== RACER_COUNT) return undefined;
  return first === undefined || second === undefined ? undefined : [first, second];
}

function reportRace(call: NodeRecord, work: NodeRecord, delay: NodeRecord, context: Context): void {
  const textOf = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));
  const named = isNumberLiteral(delay);
  const workText = work['type'] === 'SequenceExpression' ? `(${textOf(work)})` : textOf(work);
  context.report({
    node: asNode(call),
    messageId: named ? 'raceWithSleep' : 'raceWithUnnamedDelay',
    data: {
      race: textOf(call),
      replacement: `timeout(${workText}, ${named ? textOf(delay) : UNNAMED_DELAY})`,
    },
  });
}

function checkRace(call: NodeRecord, file: RuleFile): void {
  if (!file.core.isImported(call['callee'], RACE_EXPORT)) return;
  const racers = racersOf(call);
  if (racers === undefined) return;
  const [first, second] = racers;
  const left = sleeperDelayOf(first, file);
  const right = sleeperDelayOf(second, file);
  if (left === undefined && right !== undefined) reportRace(call, first, right, file.context);
  if (left !== undefined && right === undefined) reportRace(call, second, left, file.context);
}

function createRaceWithSleep(context: Context) {
  const file: RuleFile = { context, core: createCoreImports(context) };
  return {
    Program(program: Node): void {
      file.core.read(program);
    },
    CallExpression(node: Node): void {
      checkRace(asRecord(node), file);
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
