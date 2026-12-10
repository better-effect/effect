import type { Fixer, Node } from '@oxlint/plugins';
import { isEmitted, emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { applyEdits } from '../kit/edits.ts';
import { replacedImportEdits } from '../kit/import-kind.ts';
import type { Edit } from '../kit/edits.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { opNameAt } from '../kit/op-naming.ts';
import { coreCalleeOf } from '../kit/core-callee.ts';
import type { CoreCallee } from '../kit/core-callee.ts';
import { opBlock, queryOf } from './migrate-combinators/suggest.ts';
import { enclosingFunction, planBody, spanFix } from './migrate-resources/body.ts';
import type { BodyPlan } from './migrate-resources/body.ts';
import { migratedOpThunk, releaseText } from './migrate-resources/release.ts';
import type { ReleaseContext } from './migrate-resources/release.ts';
import { identifierNames, valueReadText } from './migrate-resources/rename.ts';
import { spanningReplacement } from './migrate-services/edits.ts';
import { messagesOf } from '../catalogue.ts';
import { lineIndent } from '../kit/text.ts';
import { childOf, isProgramNode } from '../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const USE_ALIAS = 'useOp';

const RESOURCE_MEMBERS: ReadonlySet<string> = new Set([
  'acquireUseRelease',
  'acquireRelease',
  'ensuring',
  'addFinalizer',
  'scoped',
]);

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

function opBodyFunction(node: unknown): NodeRecord | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return undefined;
  const callee = node['callee'];
  const args = nodesOf(node['arguments']);
  const isOp =
    isRecord(callee) &&
    callee['type'] === 'CallExpression' &&
    isRecord(callee['callee']) &&
    callee['callee']['type'] === 'Identifier' &&
    isEmitted(callee['callee']['name'], 'op');
  const fn = args[0];
  return isOp && fn !== undefined && fn['type'] !== 'SpreadElement' ? fn : undefined;
}

function linesThen(lines: readonly (string | undefined)[], last: string): string[] | undefined {
  const out: string[] = [];
  for (const line of lines) {
    if (line === undefined) return undefined;
    out.push(line);
  }
  out.push(last);
  return out;
}

function releaseContextOf(shape: ResourceShape | undefined, useName: string): ReleaseContext {
  return shape === undefined ? { useName } : { useName, hidden: shape.binding };
}

function freshUseName(taken: ReadonlySet<string>): string {
  if (!taken.has('use')) return 'use';
  let name = USE_ALIAS;
  for (let counter = 2; taken.has(name); counter += 1) name = `${USE_ALIAS}${String(counter)}`;
  return name;
}

function hasReturn(node: NodeRecord): boolean {
  if (node['type'] === 'ReturnStatement') return true;
  return childNodes(node).some(
    (child) =>
      child['type'] !== 'ArrowFunctionExpression' &&
      child['type'] !== 'FunctionExpression' &&
      child['type'] !== 'FunctionDeclaration' &&
      hasReturn(child),
  );
}

function blockParts(
  block: NodeRecord,
): { readonly statements: readonly NodeRecord[]; readonly result: NodeRecord } | undefined {
  const all = nodesOf(block['body']);
  const last = all.at(-1);
  const result = last?.['type'] === 'ReturnStatement' ? last['argument'] : undefined;
  const before = all.slice(0, -1);
  if (!isRecord(result) || before.some(hasReturn)) return undefined;
  return { statements: before, result };
}

interface UseParts {
  readonly useBody: NodeRecord;
  readonly result: NodeRecord;
  readonly statements: readonly NodeRecord[];
  readonly binding: string;
}

function useBindingOf(use: NodeRecord, useIsName: boolean, source: unknown): UseParts | undefined {
  if (!isPlainFunction(source)) return undefined;
  const params = nodesOf(source['params']);
  const first = params[0];
  if (params.length !== 1 || first?.['type'] !== 'Identifier') return undefined;
  const binding = String(first['name']);
  const body = useIsName ? use : childOf(use, 'body');
  if (body === undefined) return undefined;
  if (useIsName || body['type'] !== 'BlockStatement') {
    return { useBody: body, result: body, statements: [], binding };
  }
  const parts = blockParts(body);
  return parts === undefined ? undefined : { useBody: body, ...parts, binding };
}

interface ResourceShape extends UseParts {
  readonly acquire: NodeRecord;
  readonly use: NodeRecord;
  readonly useIsName: boolean;
}

function resourceShape(args: readonly NodeRecord[]): ResourceShape | undefined {
  const [acquire, use, release] = args;
  if (args.length !== 3 || acquire === undefined || use === undefined) return undefined;
  if (acquire['type'] === 'SpreadElement') return undefined;
  const useIsName = use['type'] === 'Identifier';
  const found = useBindingOf(use, useIsName, useIsName ? release : use);
  return found === undefined ? undefined : { acquire, use, useIsName, ...found };
}

export const migrateResourcesRule: YagniRule = Object.freeze(
  defineYagniRule({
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
        (fixer: Fixer): ReturnType<Fixer['replaceTextRange']> => {
          const source = context.sourceCode.text;
          const program = asRecord(context.sourceCode.ast);
          const leftovers = replacedImportEdits(source, program, range, text);
          const spanned = spanningReplacement(source, [{ range, text }, ...leftovers]);
          const edit = spanned ?? { range, text };
          return fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text);
        };
      const replaceCall = (
        node: Node,
        record: NodeRecord,
        messageId: string,
        text: string,
      ): void => {
        context.report({ node, messageId, fix: fixOf(rangeOf(record), text) });
      };
      const text = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));
      const coreOf: CoreCallee = (callee) => coreCalleeOf(context.sourceCode)(callee);
      const indented = (record: NodeRecord, block: string): string =>
        block.split('\n').join(`\n${lineIndent(context.sourceCode, record)}`);

      const hasPending = (...nodes: readonly NodeRecord[]): boolean =>
        nodes.some((node) => hasPendingInnerUse(asNode(node), bindings, true));

      const resourceParts = (
        shape: ResourceShape,
        useName: string,
        site: NodeRecord,
      ): { acquireQuery: string | undefined; useQuery: string; useLines: string[] } | undefined => {
        const { acquire, use, result, statements, useIsName, binding } = shape;
        const inlineAcquire = migratedOpThunk(acquire) !== undefined;
        const acquireQuery = inlineAcquire ? undefined : queryOf(acquire, coreOf, text, site);
        const bodyQuery = queryOf(result, coreOf, text, site);
        const useQuery =
          useIsName && bodyQuery !== undefined ? `ReturnType<${bodyQuery}>` : bodyQuery;
        const names = new Set([binding]);
        const resultText = useIsName
          ? `${text(use)}(${binding}.value)`
          : valueReadText(context.sourceCode, result, names);
        const before = statements.map((statement) =>
          valueReadText(context.sourceCode, statement, names),
        );
        if (acquireQuery === undefined && !inlineAcquire) return undefined;
        if (useQuery === undefined || resultText === undefined) return undefined;
        const useLines = linesThen(before, `return await ${useName}(${resultText});`);
        return useLines === undefined ? undefined : { acquireQuery, useQuery, useLines };
      };

      const acquireUseRelease = (node: Node, record: NodeRecord): void => {
        const args = nodesOf(record['arguments']);
        const useName = freshUseName(identifierNames(record));
        const shape = resourceShape(args);
        const released = releaseText(
          context.sourceCode,
          bindings,
          args[2],
          new Set(),
          releaseContextOf(shape, useName),
        );
        if (args.length === 3 && released.kind !== 'ok') {
          const messageId = released.kind === 'exit' ? 'fallbackReleaseExit' : 'fallbackRelease';
          context.report({ node, messageId });
          return;
        }
        if (shape === undefined || released.kind !== 'ok') {
          context.report({ node, messageId: 'fallbackResourceShape' });
          return;
        }
        if (hasPending(shape.acquire, shape.useBody)) {
          context.report({ node, messageId: 'pendingInner' });
          return;
        }
        const parts = resourceParts(shape, useName, record);
        if (parts === undefined) {
          context.report({ node, messageId: 'fallbackResourceShape' });
          return;
        }
        const { acquireQuery, useQuery, useLines } = parts;
        const releaseQuery =
          released.operand === undefined
            ? undefined
            : queryOf(released.operand, coreOf, text, record);
        const block = opBlock(
          context.sourceCode,
          [...optional(acquireQuery, 'ErrorOf'), `ErrorOf<${useQuery}>`],
          [
            ...optional(acquireQuery, 'Deps'),
            `Deps<${useQuery}>`,
            ...optional(releaseQuery, 'Deps'),
          ],
          [useName === 'use' ? 'use' : `use: ${useName}`],
          [
            `await using ${shape.binding} = await ${useName}(${emittedName(context.sourceCode, 'resource')}(${text(shape.acquire)}, ${released.text}));`,
            ...useLines,
          ],
          opNameAt(record, context.filename, context.sourceCode.text),
        );
        replaceCall(node, record, 'autoResource', indented(record, block));
      };

      const ensuring = (node: Node, record: NodeRecord): void => {
        const args = nodesOf(record['arguments']);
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
        if (hasPending(operand, cleanup)) {
          context.report({ node, messageId: 'pendingInner' });
          return;
        }
        const operandQuery = queryOf(operand, coreOf, undefined, record);
        const cleanupQuery = queryOf(cleanup, coreOf, undefined, record);
        if (operandQuery === undefined || cleanupQuery === undefined) {
          context.report({ node, messageId: 'fallbackResourceShape' });
          return;
        }
        const block = opBlock(
          context.sourceCode,
          [`ErrorOf<${operandQuery}>`],
          [`Deps<${operandQuery}>`, `Deps<${cleanupQuery}>`],
          ['use'],
          [
            `try { return await use(${text(operand)}); } finally { await use(${emittedName(context.sourceCode, 'shield')}(${text(cleanup)})); }`,
          ],
          opNameAt(record, context.filename, context.sourceCode.text),
        );
        replaceCall(node, record, 'autoEnsuring', indented(record, block));
      };

      const isUnderScoped = (fn: NodeRecord | undefined): boolean => {
        const opCall = fn === undefined ? undefined : parentOf(fn);
        const scopedCall = opCall === undefined ? undefined : parentOf(opCall);
        return scopedCall !== undefined && isScopedOf(scopedCall, opCall);
      };

      const siteCall = (node: Node, record: NodeRecord): void => {
        const fn = enclosingFunction(record);
        const plan = fn === undefined ? undefined : bodyPlan(fn);
        const site = plan?.sites.get(record);
        if (plan === undefined || site === undefined) {
          context.report({ node, messageId: 'fallbackResourceShape' });
          return;
        }
        const fix =
          plan.owner === record && !isUnderScoped(fn)
            ? spanFix(context.sourceCode, plan.edits)
            : undefined;
        if (fix === undefined) context.report({ node, messageId: site.messageId });
        else context.report({ node, messageId: site.messageId, fix: fixOf(fix.range, fix.text) });
      };

      const isScopedOf = (call: NodeRecord, arg: NodeRecord | undefined): boolean => {
        const callee = call['callee'];
        if (call['type'] !== 'CallExpression' || !isRecord(callee) || arg === undefined)
          return false;
        if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return false;
        const used = resolveEffectMember(asNode(callee), bindings);
        const args = nodesOf(call['arguments']);
        return used?.module === 'Effect' && used.member === 'scoped' && args[0] === arg;
      };

      const scoped = (node: Node, record: NodeRecord): void => {
        const args = nodesOf(record['arguments']);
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
          if (!isProgramNode(program)) return;
          bindings = collectBindingsWithGlobals(context.sourceCode, program);
        },
        CallExpression: checkCall,
      };
    },
  }),
);
