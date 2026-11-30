import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { withTestingBindings } from './migrate-time/testing-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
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
import { clockEntryRemoval, clockOptionPlan } from './migrate-time/clock-option.ts';
import { constructorToMs, durationArgument, memberOf } from './migrate-time/duration.ts';
import type { Plan } from './migrate-time/plan.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [{ readonly runtimeFactoryImports: readonly string[] }];
const DEFAULT_OPTIONS: Options = [{ runtimeFactoryImports: [] }];

/** Source text of an op that reads the clock through the context. */
export function nowOpText(opName: string): string {
  return `${opName}()(async ({ now }) => now())`;
}

/** Parent node types in which an expression with spaces needs no extra parentheses. */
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

/** Names an op text at its definition (SP-15): span wrapper, binding, property key, else the site name. */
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
  return Array.isArray(call['arguments']) ? (call['arguments'] as readonly NodeRecord[]) : [];
}

/** True when `node` is the duration argument of an `Effect.sleep` call that this rule rewrites as a whole. */
function isAbsorbedBySleep(node: NodeRecord, context: ClockContext): boolean {
  const parent = parentOf(node);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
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

function memberPlan(node: NodeRecord, context: ClockContext): Plan | undefined {
  const use = memberOf(node, context.bindings);
  if (use === undefined) return undefined;
  const parent = parentOf(node);
  if (use.module === 'TestClock') {
    const ownedByCall =
      parent !== undefined &&
      parent['callee'] === node &&
      (isMoverCall(parent, context) || isTestClockLayerCall(parent, context.bindings));
    return ownedByCall ? undefined : { messageId: 'fallbackClock', auto: false };
  }
  if (use.module === 'Clock' && use.member === 'Clock') {
    const ownedByLayer =
      parent !== undefined &&
      ((argsOf(parent)[0] === node && isClockLayerCall(parent, context)) ||
        isClockEffectLayerPart(node, context));
    return ownedByLayer ? undefined : { messageId: 'fallbackClock', auto: false };
  }
  if (use.module === 'Clock' && use.member === 'currentTimeMillis') {
    return isInsideEffectGenerator(asNode(node), context.bindings)
      ? undefined
      : replacement(
          node,
          'autoNow',
          named(node, context, nowOpText(emittedName(context.sourceCode, 'op'))),
        );
  }
  if (use.module !== 'Duration' || isAbsorbedBySleep(node, context)) return undefined;
  const text = constructorToMs(node, context.bindings, context.sourceCode);
  return text === undefined ? undefined : replacement(node, 'autoDuration', text);
}

/** Plan of an object entry `clock: () => <clock fixture>`: a clock is a run option, so the entry stays a manual item. */
function clockEntryPlan(
  node: NodeRecord,
  context: ClockContext,
  factories: ReadonlySet<string>,
): Plan | undefined {
  const parent = parentOf(node);
  const value = node['value'];
  if (
    parent?.['type'] !== 'ObjectExpression' ||
    node['computed'] === true ||
    node['shorthand'] === true ||
    !isRecord(node['key']) ||
    node['key']['type'] !== 'Identifier' ||
    node['key']['name'] !== 'clock' ||
    !isRecord(value) ||
    value['type'] !== 'ArrowFunctionExpression' ||
    !Array.isArray(value['params']) ||
    value['params'].length !== 0 ||
    !isRecord(value['body']) ||
    !isClockFixture(value['body'], context.sourceCode, context.bindings)
  ) {
    return undefined;
  }
  return (
    clockEntryRemoval(node, factories) ?? {
      messageId: 'fallbackClock',
      auto: false,
    }
  );
}

function callPlan(
  node: NodeRecord,
  context: ClockContext,
  movers: ReadonlyMap<NodeRecord, Plan>,
  factories: ReadonlySet<string>,
): Plan | undefined {
  const optioned = clockOptionPlan(node, context.sourceCode, factories);
  if (optioned !== undefined) return optioned;
  const layer = clockLayerPlan(node, context) ?? clockEffectLayerPlan(node, context);
  if (layer !== undefined) return layer;
  const testLayer = testClockLayerPlan(node, context);
  if (testLayer !== undefined) return testLayer;
  const provided = provideClockPlan(node, context);
  if (provided !== undefined) return provided;
  const mover = movers.get(node);
  if (mover !== undefined) return mover;
  const use = memberOf(node['callee'], context.bindings);
  const args = argsOf(node);
  const first = args[0];
  if (
    use?.module === 'Duration' &&
    use.member === 'toMillis' &&
    args.length === 1 &&
    first !== undefined
  ) {
    const text = context.sourceCode.getText(asNode(first));
    return replacement(
      node,
      'autoDuration',
      wrapped(node, first['type'] === 'SequenceExpression' ? `(${text})` : text),
    );
  }
  if (use?.module === 'Duration') {
    if (isAbsorbedBySleep(node, context)) return undefined;
    const text = constructorToMs(node, context.bindings, context.sourceCode);
    return text === undefined ? undefined : replacement(node, 'autoDuration', wrapped(node, text));
  }
  if (
    use?.module === 'Effect' &&
    use.member === 'sleep' &&
    args.length === 1 &&
    first !== undefined &&
    !isInsideEffectGenerator(asNode(node), context.bindings)
  ) {
    const duration = durationArgument(first, context.bindings, context.sourceCode);
    if (duration === undefined) return { messageId: 'fallbackClock', auto: false };
    return replacement(
      node,
      duration.parsed ? 'autoParseDuration' : 'autoDuration',
      named(node, context, sleepText(duration.text, emittedName(context.sourceCode, 'op'))),
    );
  }
  return undefined;
}

/** Rewrites Duration and Clock usage to plain milliseconds, op context members and fake clocks. */
export const migrateTimeRule: YagniRule = defineYagniRule({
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
      url: guideUrl('time'),
    },
    messages: messagesOf('migrate-time'),
  },
  defaultOptions: DEFAULT_OPTIONS,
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
        stack.push(...childNodes(next));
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
        const sourceCode: SourceCode = context.sourceCode;
        const bindings: Bindings = withTestingBindings(
          collectBindingsWithGlobals(sourceCode, program as unknown as ESTree.Program),
          program as unknown as ESTree.Program,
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
});
