import type { ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { applyEdits } from '../kit/edits.ts';
import type { Edit } from '../kit/edits.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { opNameAt, withOpName } from '../kit/op-naming.ts';
import { coreCalleeOf } from '../kit/core-callee.ts';
import type { CoreCallee } from '../kit/core-callee.ts';
import { opBlock, queryOf } from './migrate-combinators/suggest.ts';
import { loggerFactory, standaloneLoggerBlock } from './migrate-logging/logger.ts';
import { LEVEL_OF, loggerArguments } from './migrate-logging/message.ts';
import { LAYER_MERGE_MEMBERS, layerCallMember } from './migrate-services/layers.ts';
import { enclosingFunction, logBodyEdits, LOGGER_TYPE } from './migrate-logging/op-body.ts';
import type { LogStatement } from './migrate-logging/op-body.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function lineIndent(sourceCode: SourceCode, node: NodeRecord): string {
  const line = (node['loc'] as { start: { line: number } }).start.line;
  return /^\s*/.exec(sourceCode.lines[line - 1] ?? '')?.[0] ?? '';
}

/** The statement `await use(<call>);` that holds `call`, when it has that shape. */
function awaitedStatement(call: NodeRecord): NodeRecord | undefined {
  const wrapper = parentOf(call);
  if (wrapper?.['type'] !== 'CallExpression' || nameOf(wrapper['callee']) !== 'use') {
    return undefined;
  }
  const awaited = parentOf(wrapper);
  const statement = awaited === undefined ? undefined : parentOf(awaited);
  return awaited?.['type'] === 'AwaitExpression' && statement?.['type'] === 'ExpressionStatement'
    ? statement
    : undefined;
}

interface GroupPlan {
  readonly edits: readonly Edit[] | undefined;
  readonly owner: NodeRecord | undefined;
}

/** Rewrites Effect log calls and logger layers into the declared `deps.log` logger. */
export const migrateLoggingRule: YagniRule = defineYagniRule({
  name: 'migrate-logging',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description:
        'Replace Effect log calls and logger layers with the declared logger dependency.',
      url: guideUrl('logging'),
    },
    messages: messagesOf('migrate-logging'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let groups = new WeakMap<object, GroupPlan>();
    const text = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));
    /** Core export of a callee; resolved per file (the source code is not readable while the rule is created). */
    const coreOf: CoreCallee = (callee) => coreCalleeOf(context.sourceCode)(callee);
    const fixOf =
      (range: readonly [number, number], replacement: string) =>
      (fixer: Fixer): ReturnType<Fixer['replaceTextRange']> =>
        fixer.replaceTextRange([range[0], range[1]], replacement);
    const replaceCall = (node: Node, record: NodeRecord, messageId: string, out: string): void => {
      context.report({ node, messageId, fix: fixOf(rangeOf(record), out) });
    };

    const logMember = (call: NodeRecord): string | undefined => {
      const callee = call['callee'];
      if (call['type'] !== 'CallExpression' || !isRecord(callee)) return undefined;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
        return undefined;
      const used = resolveEffectMember(asNode(callee), bindings);
      return used?.module === 'Effect' && LEVEL_OF[used.member] !== undefined
        ? used.member
        : undefined;
    };

    const firstCall = (statement: NodeRecord): NodeRecord | undefined => {
      const awaited = statement['expression'];
      const use = isRecord(awaited) ? awaited['argument'] : undefined;
      return isRecord(use) ? (use['arguments'] as readonly NodeRecord[])[0] : undefined;
    };

    const statementsOf = (fn: NodeRecord): readonly LogStatement[] => {
      const found: LogStatement[] = [];
      const walk = (node: NodeRecord): void => {
        if (node['type'] === 'ExpressionStatement' && enclosingFunction(node) === fn) {
          const awaited = node['expression'];
          const use = isRecord(awaited) ? awaited['argument'] : undefined;
          const call = isRecord(use) ? (use['arguments'] as readonly NodeRecord[])[0] : undefined;
          const member = call === undefined ? undefined : logMember(call);
          const args = call === undefined ? [] : (call['arguments'] as readonly NodeRecord[]);
          const rendered = loggerArguments(context.sourceCode, args);
          if (
            call !== undefined &&
            member !== undefined &&
            awaitedStatement(call) === node &&
            rendered !== undefined
          ) {
            found.push({
              statement: node,
              replacement: (deps) => `${deps}.log.${LEVEL_OF[member] ?? 'info'}(${rendered});`,
            });
          }
        }
        for (const child of childNodes(node)) walk(child);
      };
      walk(fn['body'] as NodeRecord);
      return found;
    };

    const groupOf = (fn: NodeRecord): GroupPlan => {
      const cached = groups.get(fn);
      if (cached !== undefined) return cached;
      const statements = statementsOf(fn);
      const edits =
        statements.length === 0 ? undefined : logBodyEdits(context.sourceCode, fn, statements);
      const first = statements[0];
      const plan: GroupPlan = {
        edits,
        owner: first === undefined ? undefined : firstCall(first.statement),
      };
      groups.set(fn, plan);
      return plan;
    };

    const logCall = (node: Node, record: NodeRecord, member: string): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      const rendered = loggerArguments(context.sourceCode, args);
      if (rendered === undefined) {
        context.report({ node, messageId: 'fallbackLog' });
        return;
      }
      const statement = awaitedStatement(record);
      const fn = statement === undefined ? undefined : enclosingFunction(statement);
      const group = fn === undefined ? undefined : groupOf(fn);
      if (group?.edits !== undefined) {
        const edits = group.edits;
        const first = Math.min(...edits.map((edit) => edit.range[0]));
        const last = Math.max(...edits.map((edit) => edit.range[1]));
        if (group.owner === record) {
          const out = applyEdits(context.sourceCode, [first, last], edits);
          context.report({ node, messageId: 'autoLog', fix: fixOf([first, last], out) });
        } else context.report({ node, messageId: 'autoLog' });
        return;
      }
      const level = LEVEL_OF[member] ?? 'info';
      replaceCall(
        node,
        record,
        'autoLog',
        withOpName(
          `${emittedName(context.sourceCode, 'op')}<{ deps: { log: ${LOGGER_TYPE} } }>()(async ({ deps }) => { deps.log.${level}(${rendered}); })`,
          opNameAt(record, context.filename, context.sourceCode.text),
        ),
      );
    };

    const annotate = (node: Node, record: NodeRecord): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      const [body, attributes] = args;
      if (
        args.length !== 2 ||
        body === undefined ||
        body['type'] === 'SpreadElement' ||
        attributes?.['type'] !== 'ObjectExpression'
      ) {
        context.report({ node, messageId: 'fallbackLogAnnotation' });
        return;
      }
      if (hasPendingInnerUse(asNode(body), bindings, true)) {
        context.report({ node, messageId: 'pendingInner' });
        return;
      }
      const query = queryOf(body, coreOf);
      if (query === undefined) {
        context.report({ node, messageId: 'fallbackLogAnnotation' });
        return;
      }
      const block = opBlock(
        context.sourceCode,
        [`ErrorOf<${query}>`],
        [`Deps<${query}> & { log: ${LOGGER_TYPE} }`],
        ['use', 'deps'],
        [
          `return await use(${emittedName(context.sourceCode, 'provide')}(${text(body)}, { log: deps.log.child(${text(attributes)}) }));`,
        ],
        opNameAt(record, context.filename, context.sourceCode.text),
      );
      replaceCall(
        node,
        record,
        'autoLogChild',
        block.split('\n').join(`\n${lineIndent(context.sourceCode, record)}`),
      );
    };

    const isLayerMake = (record: NodeRecord): boolean => {
      const array = parentOf(record);
      const layer = array === undefined ? undefined : parentOf(array);
      return (
        array?.['type'] === 'ArrayExpression' &&
        layer?.['type'] === 'CallExpression' &&
        isRecord(layer['callee']) &&
        resolveEffectMember(asNode(layer['callee']), bindings)?.member === 'layer'
      );
    };

    /** `Logger.make(...)` as the expression body of an arrow function annotated `Logger.Logger<...>`. */
    const standalone = (node: Node, record: NodeRecord): boolean => {
      const fn = parentOf(record);
      const annotation = fn?.['returnType'];
      const typeNode = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
      if (
        fn?.['type'] !== 'ArrowFunctionExpression' ||
        fn['body'] !== record ||
        !isRecord(typeNode) ||
        typeNode['type'] !== 'TSTypeReference' ||
        !isRecord(typeNode['typeName'])
      ) {
        return false;
      }
      const named = resolveEffectMember(asNode(typeNode['typeName']), bindings);
      if (named?.module !== 'Logger' || named.member !== 'Logger') return false;
      const [typeStart, typeEnd] = rangeOf(typeNode);
      const [bodyStart, bodyEnd] = rangeOf(record);
      const block = standaloneLoggerBlock(
        context.sourceCode,
        record,
        lineIndent(context.sourceCode, record),
        lineIndent(context.sourceCode, fn),
      );
      if (block === undefined) return false;
      const between = context.sourceCode.text.slice(typeEnd, bodyStart).trimEnd();
      context.report({
        node,
        messageId: 'autoLogger',
        fix: fixOf([typeStart, bodyEnd], `${LOGGER_TYPE}${between} ${block}`),
      });
      return true;
    };

    /**
     * True when `call` is the deps of `Effect.provide(op, deps)` or of the data-last `Effect.provide(deps)`, directly or
     * as an argument of `Layer.merge`-like calls (any depth) that are those deps: migrate-services spreads such a merge
     * into plain deps, which hold the service itself.
     */
    const isProvideDeps = (call: NodeRecord): boolean => {
      let deps = call;
      let parent = parentOf(deps);
      while (
        parent !== undefined &&
        (parent['arguments'] as readonly unknown[] | undefined)?.includes(deps) === true &&
        LAYER_MERGE_MEMBERS.has(layerCallMember(parent, bindings) ?? '')
      ) {
        deps = parent;
        parent = parentOf(deps);
      }
      const callee = parent?.['callee'];
      if (parent?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return false;
      const used = resolveEffectMember(asNode(callee), bindings);
      const args = parent['arguments'] as readonly NodeRecord[];
      const isDeps = args.length === 1 ? args[0] === deps : args[1] === deps;
      return used?.module === 'Effect' && used.member === 'provide' && isDeps;
    };

    const loggerCall = (node: Node, record: NodeRecord, use: EffectMember): void => {
      if (use.member === 'make') {
        if (!isLayerMake(record) && !standalone(node, record)) {
          context.report({ node, messageId: 'fallbackLogger' });
        }
        return;
      }
      if (use.member !== 'layer') return;
      const args = record['arguments'] as readonly NodeRecord[];
      const list = args[0];
      const elements = list?.['type'] === 'ArrayExpression' ? list['elements'] : undefined;
      const make: unknown =
        Array.isArray(elements) && elements.length === 1 ? elements[0] : undefined;
      const isMake =
        isRecord(make) &&
        make['type'] === 'CallExpression' &&
        isRecord(make['callee']) &&
        resolveEffectMember(asNode(make['callee']), bindings)?.member === 'make';
      const projectLogger =
        isRecord(make) &&
        make['type'] === 'CallExpression' &&
        isRecord(make['callee']) &&
        make['callee']['type'] === 'Identifier' &&
        resolveEffectMember(asNode(make['callee']), bindings) === undefined;
      const factory =
        args.length === 1 && isMake
          ? loggerFactory(
              context.sourceCode,
              make,
              lineIndent(context.sourceCode, record),
              isProvideDeps(record),
            )
          : args.length === 1 && projectLogger
            ? `{ log: ${isProvideDeps(record) ? '' : '() => '}${context.sourceCode.getText(asNode(make))} }`
            : undefined;
      if (factory === undefined) context.report({ node, messageId: 'fallbackLogger' });
      else replaceCall(node, record, 'autoLogger', factory);
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module === 'Logger') {
        loggerCall(node, record, use);
        return;
      }
      if (use?.module !== 'Effect' || isInsideEffectGenerator(node, bindings)) return;
      if (LEVEL_OF[use.member] !== undefined) logCall(node, record, use.member);
      else if (use.member === 'annotateLogs') annotate(node, record);
      else if (use.member === 'withLogSpan') {
        context.report({ node, messageId: 'fallbackLogAnnotation' });
      }
    };

    return {
      Program(program: Node): void {
        groups = new WeakMap();
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: checkCall,
    };
  },
});
