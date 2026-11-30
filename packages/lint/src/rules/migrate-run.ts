import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { canIntroduceName } from '../kit/names.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { isTestFile } from '../kit/test-file.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { declaratorOfAwaitedRun, exitUsage } from './migrate-run/exit-usage.ts';
import { flippedFailureTag } from './migrate-run/flip-tag.ts';
import {
  OUTCOME_NAME,
  hoistedLines,
  indentOf,
  inlineThen,
  planHoist,
} from './migrate-run/hoist-run.ts';
import type { HoistPlan } from './migrate-run/hoist-run.ts';
import { callsSyncPlainFunction, enclosingFunction } from './migrate-run/run-sync.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type ScopeArgument = Parameters<Context['sourceCode']['getScope']>[0];
type Context = Parameters<Parameters<typeof defineYagniRule>[0]['createOnce']>[0];

/** Rewrites Effect run functions into `run` with an explicit kind check on the outcome. */
export const migrateRunRule: YagniRule = defineYagniRule({
  name: 'migrate-run',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect run functions with run and an explicit outcome kind check.',
      url: guideUrl('running'),
    },
    messages: messagesOf('migrate-run'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let testFile = false;
    let claimed = new WeakMap<object, Set<string>>();

    /** `Effect.provide(op, deps)` call: the op and the deps nodes, or undefined for any other node. */
    const providedParts = (
      node: NodeRecord | undefined,
    ): { readonly op: NodeRecord; readonly deps: NodeRecord } | undefined => {
      if (node?.['type'] !== 'CallExpression' || !isRecord(node['callee'])) return undefined;
      const callee = node['callee'];
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') {
        return undefined;
      }
      const used = resolveEffectMember(asNode(callee), bindings);
      const args = node['arguments'] as readonly NodeRecord[];
      const [op, deps] = args;
      if (used?.module !== 'Effect' || used.member !== 'provide' || args.length !== 2) {
        return undefined;
      }
      return op === undefined ||
        deps === undefined ||
        op['type'] === 'SpreadElement' ||
        deps['type'] === 'SpreadElement'
        ? undefined
        : { op, deps };
    };

    /** True when the call still holds a use that another rule rewrites first (a provided op is read through its parts). */
    const pendingIn = (call: NodeRecord): boolean => {
      const operand = (call['arguments'] as readonly NodeRecord[])[0];
      const provided = providedParts(operand);
      return provided === undefined
        ? hasPendingInnerUse(asNode(call), bindings)
        : hasPendingInnerUse(asNode(provided.op), bindings, true) ||
            hasPendingInnerUse(asNode(provided.deps), bindings, true);
    };

    /** `run(operand, {}[, options])` text, or undefined for a call shape that is not translated. */
    const runText = (call: NodeRecord): string | undefined => {
      const args = call['arguments'] as readonly NodeRecord[];
      const [operand, options] = args;
      if (
        operand === undefined ||
        args.length > 2 ||
        args.some((a) => a['type'] === 'SpreadElement')
      ) {
        return undefined;
      }
      return runOf(operand, options);
    };
    const runOf = (operand: NodeRecord, options: NodeRecord | undefined): string => {
      const provided = providedParts(operand);
      const operandText = context.sourceCode.getText(asNode(provided?.op ?? operand));
      const depsText =
        provided === undefined ? '{}' : context.sourceCode.getText(asNode(provided.deps));
      return options === undefined
        ? `run(${operandText}, ${depsText})`
        : `run(${operandText}, ${depsText}, ${context.sourceCode.getText(asNode(options))})`;
    };

    const freshOutcomeName = (call: NodeRecord, statement: NodeRecord): string => {
      const scope = context.sourceCode.getScope(asNode(call) as unknown as ScopeArgument);
      const used = claimed.get(statement) ?? new Set<string>();
      let name = OUTCOME_NAME;
      for (let counter = 2; used.has(name) || !canIntroduceName(scope, name); counter += 1) {
        name = `${OUTCOME_NAME}${String(counter)}`;
      }
      used.add(name);
      claimed.set(statement, used);
      return name;
    };

    const hoistFix =
      (call: NodeRecord, plan: HoistPlan, text: string) =>
      (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] => {
        const name = freshOutcomeName(call, plan.statement);
        const lines = hoistedLines(name, text, indentOf(context.sourceCode, plan.statement));
        const [start, end] = rangeOf(plan.statement);
        if (plan.standalone) return [fixer.replaceTextRange([start, end], lines)];
        return [
          fixer.replaceTextRange(
            [start, start],
            `${lines}\n${indentOf(context.sourceCode, plan.statement)}`,
          ),
          fixer.replaceTextRange([...rangeOf(plan.valueNode)] as [number, number], `${name}.value`),
        ];
      };

    const replaceFix = (range: readonly [number, number], text: string) => (fixer: Fixer) =>
      fixer.replaceTextRange([range[0], range[1]], text);

    /** Subject of `expect(<call>)` or `expect(await <call>)`. */
    const isExpectSubject = (valueNode: NodeRecord): boolean => {
      const parent = parentOf(valueNode);
      const callee = parent?.['callee'];
      const args = parent?.['arguments'];
      return (
        parent?.['type'] === 'CallExpression' &&
        isRecord(callee) &&
        callee['type'] === 'Identifier' &&
        callee['name'] === 'expect' &&
        Array.isArray(args) &&
        args[0] === valueNode
      );
    };

    const checkFlip = (
      call: NodeRecord,
      operand: NodeRecord,
      awaited: NodeRecord | undefined,
    ): void => {
      const flipArgs = operand['arguments'] as readonly NodeRecord[];
      const inner = flipArgs[0];
      const declarator = awaited === undefined ? undefined : parentOf(awaited);
      const tag =
        declarator?.['type'] === 'VariableDeclarator' ? flippedFailureTag(declarator) : undefined;
      if (
        awaited === undefined ||
        inner === undefined ||
        flipArgs.length !== 1 ||
        tag === undefined
      ) {
        context.report({ node: asNode(call), messageId: 'fallbackFlipTag' });
        return;
      }
      const options = (call['arguments'] as readonly NodeRecord[])[1];
      context.report({
        node: asNode(awaited),
        messageId: 'autoRun',
        fix: replaceFix(
          rangeOf(awaited),
          `expectFailure(await ${runOf(inner, options)}, '${tag}')`,
        ),
      });
    };

    const checkRun = (call: NodeRecord, sync: boolean): void => {
      const node = asNode(call);
      const parent = parentOf(call);
      const awaited = parent?.['type'] === 'AwaitExpression' ? parent : undefined;
      const valueNode = awaited ?? call;
      const reportNode = asNode(valueNode);
      const text = runText(call);
      const operand = (call['arguments'] as readonly NodeRecord[])[0];
      const failMessage = sync ? 'fallbackRunSync' : 'autoRun';
      if (text === undefined || operand === undefined) {
        context.report({ node, messageId: failMessage });
        return;
      }
      if (sync) {
        if (
          operand['type'] === 'CallExpression' &&
          callsSyncPlainFunction(context.sourceCode, operand)
        ) {
          context.report({
            node,
            messageId: 'autoRunSyncUnwrap',
            fix: replaceFix(rangeOf(call), context.sourceCode.getText(asNode(operand))),
          });
          return;
        }
        if (pendingIn(call)) {
          context.report({ node, messageId: 'pendingInner' });
          return;
        }
        const plan =
          enclosingFunction(call)?.['async'] === true ? planHoist(call, valueNode) : undefined;
        if (plan === undefined) context.report({ node, messageId: 'fallbackRunSync' });
        else
          context.report({
            node: reportNode,
            messageId: 'autoRun',
            fix: hoistFix(call, plan, text),
          });
        return;
      }
      if (testFile && operand['type'] === 'CallExpression') {
        const callee = operand['callee'];
        const flip = isRecord(callee) ? resolveEffectMember(asNode(callee), bindings) : undefined;
        if (flip?.module === 'Effect' && flip.member === 'flip') {
          checkFlip(call, operand, awaited);
          return;
        }
      }
      if (pendingIn(call)) {
        context.report({ node: reportNode, messageId: 'autoRun' });
        return;
      }
      if (testFile && isExpectSubject(valueNode)) {
        context.report({
          node: reportNode,
          messageId: 'autoRun',
          fix: replaceFix(rangeOf(call), `${text}.then(expectOk)`),
        });
        return;
      }
      const plan = awaited === undefined ? undefined : planHoist(call, valueNode);
      context.report({
        node: reportNode,
        messageId: 'autoRun',
        fix:
          plan === undefined
            ? replaceFix(rangeOf(call), `${text}.then(${inlineThen(OUTCOME_NAME)})`)
            : hoistFix(call, plan, text),
      });
    };

    const checkExit = (call: NodeRecord): void => {
      const node = asNode(call);
      const text = runText(call);
      if (text === undefined || pendingIn(call)) {
        context.report({ node, messageId: 'autoRunExit' });
        return;
      }
      const declarator = declaratorOfAwaitedRun(node);
      const usage =
        declarator === undefined ? undefined : exitUsage(context.sourceCode, declarator, bindings);
      const edits = usage?.edits ?? [];
      const fix = (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] => [
        fixer.replaceTextRange([...rangeOf(call)] as [number, number], text),
        ...edits.map((edit) => fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text)),
      ];
      const unrecognised = usage === undefined ? [call] : usage.unrecognised;
      if (unrecognised.length === 0) {
        context.report({ node, messageId: 'autoRunExit', fix });
        return;
      }
      unrecognised.forEach((use, index) => {
        context.report({
          node: asNode(use),
          messageId: 'fallbackExitUsage',
          ...(index === 0 ? { fix } : {}),
        });
      });
    };

    /** `run(Effect.provide(op, deps), {})`: the provided deps are the second argument of `run`. */
    const checkRunProvide = (record: NodeRecord): boolean => {
      const callee = record['callee'];
      const args = record['arguments'] as readonly NodeRecord[];
      const [first, second, ...rest] = args;
      const provided = providedParts(first);
      if (
        !isRecord(callee) ||
        callee['type'] !== 'Identifier' ||
        callee['name'] !== 'run' ||
        resolveEffectMember(asNode(callee), bindings) !== undefined ||
        provided === undefined ||
        second?.['type'] !== 'ObjectExpression' ||
        (second['properties'] as readonly unknown[]).length > 0 ||
        rest.length > 1
      ) {
        return false;
      }
      const node = asNode(record);
      if (hasPendingInnerUse(asNode(provided.op), bindings, true)) {
        context.report({ node, messageId: 'autoRunProvide' });
        return true;
      }
      const code = context.sourceCode;
      const options = rest[0];
      const tail = options === undefined ? '' : `, ${code.getText(asNode(options))}`;
      context.report({
        node,
        messageId: 'autoRunProvide',
        fix: replaceFix(
          rangeOf(record),
          `run(${code.getText(asNode(provided.op))}, ${code.getText(asNode(provided.deps))}${tail})`,
        ),
      });
      return true;
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee)) return;
      if (checkRunProvide(record)) return;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module !== 'Effect') return;
      if (use.member === 'runPromise') checkRun(record, false);
      else if (use.member === 'runSync') checkRun(record, true);
      else if (use.member === 'runPromiseExit') checkExit(record);
      else if (use.member === 'runSyncExit') context.report({ node, messageId: 'fallbackRunSync' });
      else if (use.member === 'runFork') context.report({ node, messageId: 'fallbackRunFork' });
    };

    return {
      before(): void {
        testFile = isTestFile(context.filename);
      },
      Program(program: Node): void {
        claimed = new WeakMap<object, Set<string>>();
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: checkCall,
    };
  },
});
