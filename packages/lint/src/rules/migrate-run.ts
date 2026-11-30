import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { withTestingBindings } from './migrate-time/testing-bindings.ts';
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
import { descendantsOf } from './migrate-services/edits.ts';
import { callsSyncPlainFunction, enclosingFunction } from './migrate-run/run-sync.ts';
import { siteNameOf, withOpName } from './migrate-combinators/naming.ts';

/** Names of the consts of a program initialised by `fakeClock(...)` or by a call `isClockLayer` accepts. */
function fakeClockNames(
  program: NodeRecord,
  isClockLayer: (callee: NodeRecord) => boolean,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const node of descendantsOf(program)) {
    const init = node['init'];
    const id = node['id'];
    if (node['type'] !== 'VariableDeclarator' || !isRecord(init) || !isRecord(id)) continue;
    const callee = init['callee'];
    if (init['type'] !== 'CallExpression' || !isRecord(callee) || id['type'] !== 'Identifier') {
      continue;
    }
    if (
      (callee['type'] === 'Identifier' && callee['name'] === 'fakeClock') ||
      isClockLayer(callee)
    ) {
      names.add(String(id['name']));
    }
  }
  return names;
}

/** True for an object literal whose members are all functions (a factory map: `{ store: () => impl }`). */
function isFactoryObject(object: NodeRecord): boolean {
  const properties = object['properties'] as readonly NodeRecord[];
  return (
    properties.length > 0 &&
    properties.every((property) => {
      const value = property['value'];
      return (
        property['type'] === 'Property' &&
        isRecord(value) &&
        (value['type'] === 'ArrowFunctionExpression' || value['type'] === 'FunctionExpression')
      );
    })
  );
}

/** True for a return type annotation that is an object type whose members are all function-typed properties. */
function isFactoryMapType(annotation: unknown): boolean {
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (!isRecord(type) || type['type'] !== 'TSTypeLiteral') return false;
  const members = type['members'] as readonly NodeRecord[];
  return (
    members.length > 0 &&
    members.every((member) => {
      const typed = member['typeAnnotation'];
      const inner = isRecord(typed) ? typed['typeAnnotation'] : undefined;
      return (
        member['type'] === 'TSPropertySignature' &&
        isRecord(inner) &&
        inner['type'] === 'TSFunctionType'
      );
    })
  );
}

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
    let clockNames: ReadonlySet<string> = new Set();

    /** Identifier bound in the file to a fake clock (`fakeClock(...)` or `TestClock.layer()`): a run option, never deps. */
    const isClockName = (node: NodeRecord): boolean =>
      node['type'] === 'Identifier' && clockNames.has(String(node['name']));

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
        deps['type'] === 'SpreadElement' ||
        isClockName(deps)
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

    /** Declaration node of the variable `name` visible from `from`, or undefined. */
    const declarationOf = (from: NodeRecord, name: string): NodeRecord | undefined => {
      let scope: ReturnType<Context['sourceCode']['getScope']> | null = context.sourceCode.getScope(
        asNode(from) as unknown as ScopeArgument,
      );
      while (scope !== null) {
        const variable = scope.set.get(name);
        if (variable !== undefined) {
          const definition: unknown = variable.defs[0]?.node;
          return variable.defs.length === 1 && isRecord(definition) ? definition : undefined;
        }
        scope = scope.upper;
      }
      return undefined;
    };

    /** True when `name` is a const of the file that holds a factory map, literally or as the result of a function typed as one. */
    const isFactoryMap = (from: NodeRecord, name: string): boolean => {
      const declarator = declarationOf(from, name);
      const init = declarator?.['type'] === 'VariableDeclarator' ? declarator['init'] : undefined;
      if (!isRecord(init)) return false;
      if (init['type'] === 'ObjectExpression') return isFactoryObject(init);
      const callee = init['callee'];
      if (
        init['type'] !== 'CallExpression' ||
        !isRecord(callee) ||
        callee['type'] !== 'Identifier'
      ) {
        return false;
      }
      const target = declarationOf(from, String(callee['name']));
      const fn =
        target?.['type'] === 'VariableDeclarator' && isRecord(target['init'])
          ? target['init']
          : target;
      return fn !== undefined && isFactoryMapType(fn['returnType']);
    };

    /** `run(op, factoryMap[, options])`: builds the deps with `wire(map)` first. */
    const checkRunFactoryDeps = (record: NodeRecord): boolean => {
      const callee = record['callee'];
      const args = record['arguments'] as readonly NodeRecord[];
      const [operand, deps, options] = args;
      if (
        !isRecord(callee) ||
        callee['type'] !== 'Identifier' ||
        callee['name'] !== 'run' ||
        resolveEffectMember(asNode(callee), bindings) !== undefined ||
        args.length < 2 ||
        args.length > 3 ||
        operand === undefined ||
        operand['type'] === 'SpreadElement' ||
        deps?.['type'] !== 'Identifier' ||
        !isFactoryMap(record, String(deps['name']))
      ) {
        return false;
      }
      const node = asNode(record);
      if (hasPendingInnerUse(asNode(operand), bindings, true)) {
        context.report({ node, messageId: 'autoRunFactoryDeps' });
        return true;
      }
      const code = context.sourceCode;
      const tail = options === undefined ? '' : `, ${code.getText(asNode(options))}`;
      const site = siteNameOf(context.filename, code.getLocFromIndex(rangeOf(record)[0]).line);
      const wrapper = withOpName(
        `op()(async ({ use }) => use(provide(${code.getText(asNode(operand))}, await use(wire(${String(deps['name'])}).deps))))`,
        site,
      );
      context.report({
        node,
        messageId: 'autoRunFactoryDeps',
        fix: replaceFix(rangeOf(record), `run(${wrapper}, {}${tail})`),
      });
      return true;
    };

    /** True when `call` is an argument of a runner call (`run(...)` or `Effect.run*(...)`), which owns the provide. */
    const isRunnerOperand = (call: NodeRecord): boolean => {
      const parent = parentOf(call);
      const callee = parent?.['callee'];
      if (parent?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
      if (callee['type'] === 'Identifier' && callee['name'] === 'run') return true;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return false;
      const used = resolveEffectMember(asNode(callee), bindings);
      return used?.module === 'Effect' && used.member.startsWith('run');
    };

    /** `Effect.provide(op, deps)` outside any runner: the `provide(op, deps)` of the core. */
    const checkStandaloneProvide = (record: NodeRecord): boolean => {
      const parts = providedParts(record);
      if (parts === undefined || isRunnerOperand(record)) return false;
      const node = asNode(record);
      if (pendingIn(record)) {
        context.report({ node, messageId: 'autoRunProvide' });
        return true;
      }
      const code = context.sourceCode;
      context.report({
        node,
        messageId: 'autoRunProvide',
        fix: replaceFix(
          rangeOf(record),
          `provide(${code.getText(asNode(parts.op))}, ${code.getText(asNode(parts.deps))})`,
        ),
      });
      return true;
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee)) return;
      if (checkRunProvide(record) || checkRunFactoryDeps(record)) return;
      if (checkStandaloneProvide(record)) return;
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
        bindings = withTestingBindings(
          collectBindingsWithGlobals(context.sourceCode, program as unknown as ESTree.Program),
          program as unknown as ESTree.Program,
        );
        clockNames = fakeClockNames(asRecord(program), (callee) => {
          const used = resolveEffectMember(asNode(callee), bindings);
          return used?.module === 'TestClock' && used.member === 'layer';
        });
      },
      CallExpression: checkCall,
    };
  },
});
