import type { Fixer, Node, SourceCode } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import {
  asNode,
  asRecord,
  childNodes,
  parentOf,
  pushChildNodes,
  rangeOf,
  nodesOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { withTestingBindings } from './migrate-time/testing-bindings.ts';
import { guideURL } from '../mapping.ts';
import {
  clockEffectLayerPlan,
  clockLayerPlan,
  isClockEffectLayerPart,
  isClockLayerCall,
  isMoverCall,
  isTestClockLayerCall,
  planMovers,
  provideClockPlan,
  singleFakeClockName,
  testClockLayerPlan,
} from './migrate-time/clock.ts';
import type { ClockContext } from './migrate-time/clock.ts';
import { opNameAt, withOpName } from '../kit/op-naming.ts';
import { isClockFixture } from './migrate-time/clock-fixture.ts';
import {
  clockEntryBody,
  clockEntryRemoval,
  clockOptionPlan,
  hasFactoryCallAround,
} from './migrate-time/clock-option.ts';
import {
  constructorToMs,
  durationArgument,
  isUnreadableUnitCall,
  memberOf,
} from './migrate-time/duration.ts';
import type { Plan } from './migrate-time/plan.ts';
import { randomPlan } from './migrate-time/random.ts';
import { isProgramNode } from '../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [{ readonly runtimeFactoryImports: readonly string[] }];
const DEFAULT_OPTIONS: Options = Object.freeze([
  Object.freeze({ runtimeFactoryImports: Object.freeze([]) }),
]);

export function nowOpText(opName: string): string {
  return `${opName}()(async ({ now }) => now())`;
}

const SAFE_PARENTS: ReadonlySet<string> = new Set([
  'ExpressionStatement',
  'VariableDeclarator',
  'ReturnStatement',
  'CallExpression',
  'NewExpression',
  'ArrayExpression',
  'Property',
  'ArrowFunctionExpression',
  'AssignmentExpression',
  'AssignmentPattern',
  'PropertyDefinition',
  'TemplateLiteral',
  'AwaitExpression',
]);

function sleepText(ms: string, opName: string): string {
  return `${opName}()(async ({ sleep }) => { await sleep(${ms}); })`;
}

function named(node: NodeRecord, context: ClockContext, text: string): string {
  return withOpName(text, opNameAt(node, context.filename, context.sourceCode.text));
}

function wrapped(node: NodeRecord, text: string): string {
  const parent = parentOf(node);
  if (!text.includes(' ') || parent === undefined || SAFE_PARENTS.has(String(parent['type']))) {
    return text;
  }
  return `(${text})`;
}

function replacement(node: NodeRecord, messageId: string, text: string): Plan {
  return { messageId, auto: true, fix: { range: rangeOf(node), text } };
}

function argsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

function isAbsorbedBySleep(node: NodeRecord, context: ClockContext): boolean {
  const parent = parentOf(node);
  if (parent?.['type'] !== 'CallExpression') return false;
  if (argsOf(parent)[0] !== node) return false;
  if (constructorToMs(node, context.bindings, context.sourceCode) === undefined) return false;
  const use = memberOf(parent['callee'], context.bindings);
  return (
    use?.module === 'Effect' &&
    use.member === 'sleep' &&
    !isInsideEffectGenerator(asNode(parent), context.bindings)
  );
}

function typePlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  const use = memberOf(node, context.bindings);
  if (use?.module === 'Duration' && use.member === 'Duration') {
    return replacement(node, 'autoDuration', 'number');
  }
  const isClock = use?.module === 'Clock' && use.member === 'Clock';
  return isClock || use?.module === 'TestClock'
    ? { messageId: 'fallbackClock', auto: false }
    : undefined;
}

function fallbackClock(): Plan {
  return { messageId: 'fallbackClock', auto: false };
}

function isOwnedTestClockCallee(node: NodeRecord, context: ClockContext): boolean {
  const parent = parentOf(node);
  if (parent?.['callee'] !== node) return false;
  return isMoverCall(parent, context) || isTestClockLayerCall(parent, context.bindings);
}

function isOwnedClockService(node: NodeRecord, context: ClockContext): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  if (argsOf(parent)[0] === node && isClockLayerCall(parent, context)) return true;
  return isClockEffectLayerPart(node, context);
}

function currentTimePlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  if (isInsideEffectGenerator(asNode(node), context.bindings)) return undefined;
  return replacement(
    node,
    'autoNow',
    named(node, context, nowOpText(emittedName(context.sourceCode, 'op'))),
  );
}

function durationMemberPlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  if (isAbsorbedBySleep(node, context)) return undefined;
  const text = constructorToMs(node, context.bindings, context.sourceCode);
  return text === undefined ? undefined : replacement(node, 'autoDuration', text);
}

function clockMemberPlan(
  node: NodeRecord,
  member: string,
  context: ClockContext,
): Plan | undefined {
  if (member === 'Clock') return isOwnedClockService(node, context) ? undefined : fallbackClock();
  return member === 'currentTimeMillis' ? currentTimePlan(node, context) : undefined;
}

function memberPlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  const use = memberOf(node, context.bindings);
  if (use === undefined) return undefined;
  if (use.module === 'TestClock') {
    return isOwnedTestClockCallee(node, context) ? undefined : fallbackClock();
  }
  if (use.module === 'Clock') return clockMemberPlan(node, use.member, context);
  if (use.module === 'Random') return randomPlan(node, context);
  return use.module === 'Duration' ? durationMemberPlan(node, context) : undefined;
}

function clockEntryPlan(
  node: NodeRecord,
  context: ClockContext,
  factories: ReadonlySet<string>,
): Plan | undefined {
  const body = clockEntryBody(node);
  if (body === undefined) return undefined;
  if (!isClockFixture(body, context.sourceCode, context.bindings)) {
    return hasFactoryCallAround(node, factories) ? fallbackClock() : undefined;
  }
  return clockEntryRemoval(node, factories) ?? fallbackClock();
}

function durationCallPlan(
  node: NodeRecord,
  member: string,
  context: ClockContext,
): Plan | undefined {
  const args = argsOf(node);
  const first = args[0];
  if (member === 'toMillis' && args.length === 1 && first !== undefined) {
    const text = context.sourceCode.getText(asNode(first));
    return replacement(
      node,
      'autoDuration',
      wrapped(node, first['type'] === 'SequenceExpression' ? `(${text})` : text),
    );
  }
  if (isAbsorbedBySleep(node, context)) return undefined;
  const text = constructorToMs(node, context.bindings, context.sourceCode);
  if (text !== undefined) return replacement(node, 'autoDuration', wrapped(node, text));
  return isUnreadableUnitCall(node, context.bindings)
    ? { messageId: 'fallbackDuration', auto: false }
    : undefined;
}

function sleepCallPlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  const args = argsOf(node);
  const first = args[0];
  if (args.length !== 1 || first === undefined) return undefined;
  if (isInsideEffectGenerator(asNode(node), context.bindings)) return undefined;
  const duration = durationArgument(first, context.bindings, context.sourceCode);
  if (duration === undefined) return fallbackClock();
  return replacement(
    node,
    duration.parsed ? 'autoParseDuration' : 'autoDuration',
    named(node, context, sleepText(duration.text, emittedName(context.sourceCode, 'op'))),
  );
}

function timeCallPlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  const use = memberOf(node['callee'], context.bindings);
  if (use?.module === 'Duration') return durationCallPlan(node, use.member, context);
  if (use?.module === 'Random') return randomPlan(node, context);
  const isSleep = use?.module === 'Effect' && use.member === 'sleep';
  return isSleep ? sleepCallPlan(node, context) : undefined;
}

function callPlan(
  node: NodeRecord,
  context: ClockContext,
  movers: ReadonlyMap<NodeRecord, Plan>,
  factories: ReadonlySet<string>,
): Plan | undefined {
  return (
    clockOptionPlan(node, context, factories) ??
    clockLayerPlan(node, context) ??
    clockEffectLayerPlan(node, context) ??
    testClockLayerPlan(node, context) ??
    provideClockPlan(node, context) ??
    movers.get(node) ??
    timeCallPlan(node, context)
  );
}

export const migrateTimeRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-time',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { runtimeFactoryImports: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Replace Effect durations and clock access with milliseconds, op context members and fake clocks.',
        url: guideURL('time'),
      },
    },
    createOnce: (context) => {
      let factories: ReadonlySet<string> = new Set();
      let clock: ClockContext | undefined;
      let movers: ReadonlyMap<NodeRecord, Plan> = new Map();
      const planOf = (node: NodeRecord, current: ClockContext): Plan | undefined => {
        const type = node['type'];
        if (type === 'TSQualifiedName') return typePlan(node, current);
        if (type === 'MemberExpression') return memberPlan(node, current);
        if (type === 'Property') return clockEntryPlan(node, current, factories);
        return type === 'CallExpression' ? callPlan(node, current, movers, factories) : undefined;
      };
      const hasPlannedDescendant = (root: NodeRecord, current: ClockContext): boolean => {
        const stack: NodeRecord[] = [...childNodes(root)];
        while (stack.length > 0) {
          const next = stack.pop();
          if (next === undefined) break;
          if (planOf(next, current)?.auto === true) return true;
          pushChildNodes(stack, next);
        }
        return false;
      };
      const check = (node: Node): void => {
        if (clock === undefined) return;
        const record = asRecord(node);
        const plan = planOf(record, clock);
        if (plan === undefined) return;
        const fix = plan.fix;
        if (fix === undefined || hasPlannedDescendant(record, clock)) {
          context.report({ node, messageId: plan.messageId });
          return;
        }
        context.report({
          node,
          messageId: plan.messageId,
          fix: (fixer: Fixer) => fixer.replaceTextRange([fix.range[0], fix.range[1]], fix.text),
        });
      };
      return {
        before(): void {
          const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
          factories = new Set(options.runtimeFactoryImports);
        },
        Program(program: Node): void {
          if (!isProgramNode(program)) return;
          const sourceCode: SourceCode = context.sourceCode;
          const bindings: Bindings = withTestingBindings(
            collectBindingsWithGlobals(sourceCode, program),
            program,
          );
          const root = asRecord(program);
          const current: ClockContext = {
            bindings,
            sourceCode,
            filename: context.filename,
            clockName: singleFakeClockName(root, bindings),
          };
          clock = current;
          movers = new Map();
          movers = planMovers(
            root,
            current,
            (argument) =>
              hasPlannedDescendant(argument, current) || planOf(argument, current)?.auto === true,
          );
        },
        CallExpression: check,
        MemberExpression: check,
        Property: check,
        TSQualifiedName: check,
      };
    },
  }),
);
