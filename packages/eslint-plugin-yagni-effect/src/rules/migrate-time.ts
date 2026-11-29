import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { durationToMs } from '../kit/duration.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Source text of an op that reads the clock through the context. */
export const NOW_OP_TEXT = 'op()(async ({ now }) => now())';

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

type Plan =
  | { readonly kind: 'fix'; readonly messageId: string; readonly text: string }
  | { readonly kind: 'manual'; readonly messageId: string };

function sleepText(ms: string): string {
  return `op()(async ({ sleep }) => { await sleep(${ms}); })`;
}

function wrapped(node: NodeRecord, text: string): string {
  const parent = parentOf(node);
  if (!text.includes(' ') || parent === undefined || SAFE_PARENTS.has(String(parent['type']))) {
    return text;
  }
  return `(${text})`;
}

function resolve(node: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(node)) return undefined;
  const type = node['type'];
  if (type !== 'MemberExpression' && type !== 'TSQualifiedName' && type !== 'Identifier') {
    return undefined;
  }
  return resolveEffectMember(asNode(node), bindings);
}

function calleeUse(call: NodeRecord, bindings: Bindings): EffectMember | undefined {
  return call['type'] === 'CallExpression' ? resolve(call['callee'], bindings) : undefined;
}

/** True when `node` is the duration argument of an `Effect.sleep` call that this rule rewrites as a whole. */
function isAbsorbedBySleep(node: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(node);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
  const args = parent['arguments'] as readonly unknown[];
  const use = calleeUse(parent, bindings);
  return (
    args[0] === node &&
    use?.module === 'Effect' &&
    use.member === 'sleep' &&
    !isInsideEffectGenerator(asNode(parent), bindings)
  );
}

function planOf(sourceCode: SourceCode, node: NodeRecord, bindings: Bindings): Plan | undefined {
  const type = node['type'];
  if (type === 'TSQualifiedName') {
    const use = resolve(node, bindings);
    if (use?.module === 'Duration' && use.member === 'Duration') {
      return { kind: 'fix', messageId: 'autoDurationType', text: 'number' };
    }
    if (use?.module === 'Clock' && use.member === 'Clock') {
      return { kind: 'manual', messageId: 'manualClock' };
    }
    return undefined;
  }
  if (type === 'MemberExpression') {
    const use = resolve(node, bindings);
    if (use === undefined) return undefined;
    if (use.module === 'TestClock' || (use.module === 'Clock' && use.member === 'Clock')) {
      return { kind: 'manual', messageId: 'manualClock' };
    }
    if (use.module === 'Clock' && use.member === 'currentTimeMillis') {
      return isInsideEffectGenerator(asNode(node), bindings)
        ? undefined
        : { kind: 'fix', messageId: 'autoClock', text: NOW_OP_TEXT };
    }
    if (use.module === 'Duration' && use.member === 'zero' && !isAbsorbedBySleep(node, bindings)) {
      return { kind: 'fix', messageId: 'autoDuration', text: wrapped(node, '0') };
    }
    return undefined;
  }
  if (type !== 'CallExpression') return undefined;
  const use = calleeUse(node, bindings);
  const args = node['arguments'] as readonly NodeRecord[];
  const first = args[0];
  if (
    use?.module === 'Duration' &&
    use.member === 'toMillis' &&
    args.length === 1 &&
    first !== undefined
  ) {
    return {
      kind: 'fix',
      messageId: 'autoDuration',
      text: wrapped(
        node,
        first['type'] === 'SequenceExpression'
          ? `(${sourceCode.getText(asNode(first))})`
          : sourceCode.getText(asNode(first)),
      ),
    };
  }
  if (use?.module === 'Duration' && !isAbsorbedBySleep(node, bindings)) {
    const ms = durationToMs(asNode(node), bindings, sourceCode);
    return ms === undefined
      ? undefined
      : { kind: 'fix', messageId: 'autoDuration', text: wrapped(node, ms) };
  }
  if (
    use?.module === 'Effect' &&
    use.member === 'sleep' &&
    args.length === 1 &&
    first !== undefined &&
    !isInsideEffectGenerator(asNode(node), bindings)
  ) {
    const ms = durationToMs(asNode(first), bindings, sourceCode);
    return ms === undefined
      ? { kind: 'manual', messageId: 'manualDuration' }
      : { kind: 'fix', messageId: 'autoSleep', text: sleepText(ms) };
  }
  return undefined;
}

function hasPlannedDescendant(
  sourceCode: SourceCode,
  root: NodeRecord,
  bindings: Bindings,
): boolean {
  const stack: NodeRecord[] = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (planOf(sourceCode, current, bindings)?.kind === 'fix') return true;
    stack.push(...childNodes(current));
  }
  return false;
}

/** Rewrites Duration and Clock usage to plain milliseconds and op context members. */
export const migrateTimeRule: YagniRule = defineYagniRule({
  name: 'migrate-time',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description:
        'Replace Effect durations and clock access with milliseconds and op context members.',
      url: guideUrl('time'),
    },
    messages: {
      autoDuration: 'A duration is a plain number of milliseconds; see `#time`.',
      autoDurationType: 'The type `Duration.Duration` becomes `number`; see `#time`.',
      autoSleep: 'Sleep through the op context `sleep(ms)`; see `#time`.',
      autoClock: 'Read the time through the op context `now()`; see `#time`.',
      manualClock: 'Pass `{ clock }` in the run context instead; see `#time`.',
      manualDuration:
        'This duration cannot be converted to milliseconds automatically; see `#time`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    const check = (node: Node): void => {
      const record = asRecord(node);
      const plan = planOf(context.sourceCode, record, bindings);
      if (plan === undefined) return;
      if (plan.kind === 'manual') {
        context.report({ node, messageId: plan.messageId });
        return;
      }
      if (hasPlannedDescendant(context.sourceCode, record, bindings)) {
        context.report({ node, messageId: plan.messageId });
        return;
      }
      const [start, end] = rangeOf(record);
      context.report({
        node,
        messageId: plan.messageId,
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], plan.text),
      });
    };
    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: check,
      MemberExpression: check,
      TSQualifiedName: check,
    };
  },
});
