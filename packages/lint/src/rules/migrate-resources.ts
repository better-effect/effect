import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { applyEdits } from '../kit/edits.ts';
import type { Edit } from '../kit/edits.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { opNameAt } from './migrate-combinators/naming.ts';
import { opBlock, queryOf } from './migrate-combinators/suggest.ts';
import { enclosingFunction, planBody, spanFix } from './migrate-resources/body.ts';
import type { BodyPlan } from './migrate-resources/body.ts';
import { migratedOpThunk, releaseText } from './migrate-resources/release.ts';
import { identifierNames, valueReadText } from './migrate-resources/rename.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Name of the op context member `use` when the user code already has an identifier `use`. */
const USE_ALIAS = 'useOp';

const RESOURCE_MEMBERS: ReadonlySet<string> = new Set([
  'acquireUseRelease',
  'acquireRelease',
  'ensuring',
  'addFinalizer',
  'scoped',
]);

function lineIndent(sourceCode: SourceCode, node: NodeRecord): string {
  const line = (node['loc'] as { start: { line: number } }).start.line;
  return /^\s*/.exec(sourceCode.lines[line - 1] ?? '')?.[0] ?? '';
}

/** `Wrapper<query>` as a one-element list, or empty when the step has no type query (an inline op adds nothing). */
function optional(query: string | undefined, wrapper: string): readonly string[] {
  return query === undefined ? [] : [`${wrapper}<${query}>`];
}

function isPlainFunction(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression') &&
    node['async'] !== true
  );
}

/** The function of `op<...>()(async (...) => ...)`, when `node` is such a call. */
function opBodyFunction(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const callee = node['callee'];
  const args = node['arguments'] as readonly NodeRecord[];
  const isOp =
    isRecord(callee) &&
    callee['type'] === 'CallExpression' &&
    isRecord(callee['callee']) &&
    callee['callee']['type'] === 'Identifier' &&
    callee['callee']['name'] === 'op';
  const fn = args[0];
  return isOp && fn !== undefined && fn['type'] !== 'SpreadElement' ? fn : undefined;
}

/** Rewrites Effect resource management into `await using` resources and try/finally. */
export const migrateResourcesRule: YagniRule = defineYagniRule({
  name: 'migrate-resources',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect resource scopes with resource and await using.',
      url: guideUrl('resources'),
    },
    messages: messagesOf('migrate-resources'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let plans = new WeakMap<object, BodyPlan>();

    const bodyPlan = (fn: NodeRecord): BodyPlan => {
      const cached = plans.get(fn);
      if (cached !== undefined) return cached;
      const plan = planBody(context.sourceCode, bindings, fn, context.filename);
      plans.set(fn, plan);
      return plan;
    };
    const fixOf =
      (range: readonly [number, number], text: string) =>
      (fixer: Fixer): ReturnType<Fixer['replaceTextRange']> =>
        fixer.replaceTextRange([range[0], range[1]], text);
    const replaceCall = (node: Node, record: NodeRecord, messageId: string, text: string): void => {
      context.report({ node, messageId, fix: fixOf(rangeOf(record), text) });
    };
    const text = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));
    const indented = (record: NodeRecord, block: string): string =>
      block.split('\n').join(`\n${lineIndent(context.sourceCode, record)}`);

    const acquireUseRelease = (node: Node, record: NodeRecord): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      const [acquire, use, release] = args;
      const taken = identifierNames(record);
      let useName = 'use';
      if (taken.has('use')) {
        useName = USE_ALIAS;
        for (let counter = 2; taken.has(useName); counter += 1) {
          useName = `${USE_ALIAS}${String(counter)}`;
        }
      }
      const released = releaseText(context.sourceCode, bindings, release, new Set(), useName);
      if (args.length === 3 && released.kind !== 'ok') {
        const messageId = released.kind === 'exit' ? 'fallbackReleaseExit' : 'fallbackRelease';
        context.report({ node, messageId });
        return;
      }
      const useIsName = use?.['type'] === 'Identifier';
      const source = useIsName ? release : use;
      const params = isPlainFunction(source) ? (source['params'] as readonly NodeRecord[]) : [];
      const first = params[0];
      if (
        args.length !== 3 ||
        acquire === undefined ||
        use === undefined ||
        acquire['type'] === 'SpreadElement' ||
        !isPlainFunction(source) ||
        params.length !== 1 ||
        first?.['type'] !== 'Identifier' ||
        (!useIsName && (use['body'] as NodeRecord)['type'] === 'BlockStatement') ||
        released.kind !== 'ok'
      ) {
        context.report({ node, messageId: 'fallbackResourceShape' });
        return;
      }
      const useBody = useIsName ? use : (use['body'] as NodeRecord);
      const binding = String(first['name']);
      if (
        hasPendingInnerUse(asNode(acquire), bindings, true) ||
        hasPendingInnerUse(asNode(useBody), bindings, true)
      ) {
        context.report({ node, messageId: 'pendingInner' });
        return;
      }
      const inlineAcquire = migratedOpThunk(acquire) !== undefined;
      const acquireQuery = inlineAcquire ? undefined : queryOf(acquire);
      const bodyQuery = queryOf(useBody);
      const useQuery =
        useIsName && bodyQuery !== undefined ? `ReturnType<${bodyQuery}>` : bodyQuery;
      const useText = useIsName
        ? `${text(use)}(${binding}.value)`
        : valueReadText(context.sourceCode, useBody, new Set([binding]));
      if (
        (acquireQuery === undefined && !inlineAcquire) ||
        useQuery === undefined ||
        useText === undefined
      ) {
        context.report({ node, messageId: 'fallbackResourceShape' });
        return;
      }
      const releaseQuery = released.operand === undefined ? undefined : queryOf(released.operand);
      const block = opBlock(
        [...optional(acquireQuery, 'ErrorOf'), `ErrorOf<${useQuery}>`],
        [
          ...optional(acquireQuery, 'Deps'),
          `Deps<${useQuery}>`,
          ...optional(releaseQuery, 'Deps'),
        ],
        [useName === 'use' ? 'use' : `use: ${useName}`],
        [
          `await using ${binding} = await ${useName}(resource(${text(acquire)}, ${released.text}));`,
          `return await ${useName}(${useText});`,
        ],
        opNameAt(record, context.filename, context.sourceCode.text),
      );
      replaceCall(node, record, 'autoResource', indented(record, block));
    };

    const ensuring = (node: Node, record: NodeRecord): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      const [operand, cleanup] = args;
      if (
        args.length !== 2 ||
        operand === undefined ||
        cleanup === undefined ||
        operand['type'] === 'SpreadElement' ||
        cleanup['type'] === 'SpreadElement'
      ) {
        context.report({ node, messageId: 'fallbackResourceShape' });
        return;
      }
      if (
        hasPendingInnerUse(asNode(operand), bindings, true) ||
        hasPendingInnerUse(asNode(cleanup), bindings, true)
      ) {
        context.report({ node, messageId: 'pendingInner' });
        return;
      }
      const operandQuery = queryOf(operand);
      const cleanupQuery = queryOf(cleanup);
      if (operandQuery === undefined || cleanupQuery === undefined) {
        context.report({ node, messageId: 'fallbackResourceShape' });
        return;
      }
      const block = opBlock(
        [`ErrorOf<${operandQuery}>`],
        [`Deps<${operandQuery}>`, `Deps<${cleanupQuery}>`],
        ['use'],
        [
          `try { return await use(${text(operand)}); } finally { await use(shield(${text(cleanup)})); }`,
        ],
        opNameAt(record, context.filename, context.sourceCode.text),
      );
      replaceCall(node, record, 'autoEnsuring', indented(record, block));
    };

    const siteCall = (node: Node, record: NodeRecord): void => {
      const fn = enclosingFunction(record);
      const plan = fn === undefined ? undefined : bodyPlan(fn);
      const site = plan?.sites.get(record);
      if (plan === undefined || site === undefined) {
        context.report({ node, messageId: 'fallbackResourceShape' });
        return;
      }
      const opCall = fn === undefined ? undefined : parentOf(fn);
      const scopedCall = opCall === undefined ? undefined : parentOf(opCall);
      const underScoped = scopedCall !== undefined && isScopedOf(scopedCall, opCall);
      const fix =
        plan.owner === record && !underScoped ? spanFix(context.sourceCode, plan.edits) : undefined;
      if (fix === undefined) context.report({ node, messageId: site.messageId });
      else context.report({ node, messageId: site.messageId, fix: fixOf(fix.range, fix.text) });
    };

    const isScopedOf = (call: NodeRecord, arg: NodeRecord | undefined): boolean => {
      const callee = call['callee'];
      if (call['type'] !== 'CallExpression' || !isRecord(callee) || arg === undefined) return false;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return false;
      const used = resolveEffectMember(asNode(callee), bindings);
      const args = call['arguments'] as readonly NodeRecord[];
      return used?.module === 'Effect' && used.member === 'scoped' && args[0] === arg;
    };

    const scoped = (node: Node, record: NodeRecord): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      const arg = args[0];
      if (args.length !== 1 || arg === undefined || arg['type'] === 'SpreadElement') {
        context.report({ node, messageId: 'fallbackResourceShape' });
        return;
      }
      const [start, end] = rangeOf(record);
      const [argStart, argEnd] = rangeOf(arg);
      const fn = opBodyFunction(arg);
      const inner: readonly Edit[] = fn === undefined ? [] : bodyPlan(fn).edits;
      const unwrap: Edit[] = [
        { range: [start, argStart], text: '' },
        { range: [argEnd, end], text: '' },
      ];
      const result = applyEdits(context.sourceCode, [start, end], [...unwrap, ...inner]);
      replaceCall(node, record, 'autoScoped', result);
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee)) return;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return;
      const used = resolveEffectMember(asNode(callee), bindings);
      if (used?.module !== 'Effect' || !RESOURCE_MEMBERS.has(used.member)) return;
      if (used.member === 'acquireUseRelease') acquireUseRelease(node, record);
      else if (used.member === 'ensuring') ensuring(node, record);
      else if (used.member === 'scoped') scoped(node, record);
      else siteCall(node, record);
    };

    return {
      Program(program: Node): void {
        plans = new WeakMap();
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: checkCall,
    };
  },
});
