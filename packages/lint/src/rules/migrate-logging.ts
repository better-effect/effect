import type { Fixer, Node } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { applyEdits } from '../kit/edits.ts';
import type { Edit } from '../kit/edits.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { localNameOf } from '../kit/core-ops.ts';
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
import { lineIndent } from '../kit/text.ts';
import { childOf, isProgramNode, listOf } from '../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function awaitedStatement(call: NodeRecord): NodeRecord | undefined {
  const wrapper = parentOf(call);
  const useName = localNameOf(enclosingFunction(call), 'use');
  if (wrapper?.['type'] !== 'CallExpression' || nameOf(wrapper['callee']) !== useName) {
    return undefined;
  }
  const awaited = parentOf(wrapper);
  const statement = awaited === undefined ? undefined : parentOf(awaited);
  return awaited?.['type'] === 'AwaitExpression' && statement?.['type'] === 'ExpressionStatement'
    ? statement
    : undefined;
}

function callableCallee(call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  return isRecord(callee) &&
    (callee['type'] === 'MemberExpression' || callee['type'] === 'Identifier')
    ? callee
    : undefined;
}

function loggedCallOf(statement: NodeRecord): NodeRecord | undefined {
  const awaited = statement['expression'];
  const use = isRecord(awaited) ? awaited['argument'] : undefined;
  return isRecord(use) ? nodesOf(use['arguments'])[0] : undefined;
}

function annotateOperands(
  args: readonly NodeRecord[],
): { readonly body: NodeRecord; readonly attributes: NodeRecord } | undefined {
  const [body, attributes] = args;
  if (
    args.length !== 2 ||
    body === undefined ||
    body['type'] === 'SpreadElement' ||
    attributes?.['type'] !== 'ObjectExpression'
  ) {
    return undefined;
  }
  return { body, attributes };
}

function soleLoggerCall(layer: NodeRecord): NodeRecord | undefined {
  const args = nodesOf(layer['arguments']);
  const list = args[0];
  const elements = list?.['type'] === 'ArrayExpression' ? list['elements'] : undefined;
  const make: unknown = Array.isArray(elements) && elements.length === 1 ? elements[0] : undefined;
  return args.length === 1 && isRecord(make) && make['type'] === 'CallExpression'
    ? make
    : undefined;
}

function loggerReturnType(fn: NodeRecord | undefined, record: NodeRecord): NodeRecord | undefined {
  const annotation = fn?.['returnType'];
  const typeNode = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (fn?.['type'] !== 'ArrowFunctionExpression' || fn['body'] !== record) return undefined;
  return isRecord(typeNode) &&
    typeNode['type'] === 'TSTypeReference' &&
    isRecord(typeNode['typeName'])
    ? typeNode
    : undefined;
}

interface GroupPlan {
  readonly edits: readonly Edit[] | undefined;
  readonly owner: NodeRecord | undefined;
}

export const migrateLoggingRule: YagniRule = Object.freeze(
  defineYagniRule({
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

      const coreOf: CoreCallee = (callee) => coreCalleeOf(context.sourceCode)(callee);
      const fixOf =
        (range: readonly [number, number], replacement: string) =>
        (fixer: Fixer): ReturnType<Fixer['replaceTextRange']> =>
          fixer.replaceTextRange([range[0], range[1]], replacement);
      const replaceCall = (
        node: Node,
        record: NodeRecord,
        messageId: string,
        out: string,
      ): void => {
        context.report({ node, messageId, fix: fixOf(rangeOf(record), out) });
      };

      const logMember = (call: NodeRecord): string | undefined => {
        const callee = call['type'] === 'CallExpression' ? callableCallee(call) : undefined;
        if (callee === undefined) return undefined;
        const used = resolveEffectMember(asNode(callee), bindings);
        return used?.module === 'Effect' && LEVEL_OF[used.member] !== undefined
          ? used.member
          : undefined;
      };

      const logStatementOf = (node: NodeRecord, fn: NodeRecord): LogStatement | undefined => {
        if (node['type'] !== 'ExpressionStatement' || enclosingFunction(node) !== fn)
          return undefined;
        const call = loggedCallOf(node);
        const member = call === undefined ? undefined : logMember(call);
        const args = call === undefined ? [] : nodesOf(call['arguments']);
        const rendered = loggerArguments(context.sourceCode, args);
        if (
          call === undefined ||
          member === undefined ||
          awaitedStatement(call) !== node ||
          rendered === undefined
        ) {
          return undefined;
        }
        return {
          statement: node,
          replacement: (deps) => `${deps}.log.${LEVEL_OF[member] ?? 'info'}(${rendered});`,
        };
      };

      const statementsOf = (fn: NodeRecord): readonly LogStatement[] => {
        const found: LogStatement[] = [];
        const walk = (node: NodeRecord): void => {
          const entry = logStatementOf(node, fn);
          if (entry !== undefined) found.push(entry);
          for (const child of childNodes(node)) walk(child);
        };
        const body = childOf(fn, 'body');
        if (body !== undefined) walk(body);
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
          owner: first === undefined ? undefined : loggedCallOf(first.statement),
        };
        groups.set(fn, plan);
        return plan;
      };

      const reportGrouped = (node: Node, edits: readonly Edit[], isOwner: boolean): void => {
        if (!isOwner) {
          context.report({ node, messageId: 'autoLog' });
          return;
        }
        const first = Math.min(...edits.map((edit) => edit.range[0]));
        const last = Math.max(...edits.map((edit) => edit.range[1]));
        const out = applyEdits(context.sourceCode, [first, last], edits);
        context.report({ node, messageId: 'autoLog', fix: fixOf([first, last], out) });
      };

      const logCall = (node: Node, record: NodeRecord, member: string): void => {
        const args = nodesOf(record['arguments']);
        const rendered = loggerArguments(context.sourceCode, args);
        if (rendered === undefined) {
          context.report({ node, messageId: 'fallbackLog' });
          return;
        }
        const statement = awaitedStatement(record);
        const fn = statement === undefined ? undefined : enclosingFunction(statement);
        const group = fn === undefined ? undefined : groupOf(fn);
        if (group?.edits !== undefined) {
          reportGrouped(node, group.edits, group.owner === record);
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
        const args = nodesOf(record['arguments']);
        const operands = annotateOperands(args);
        if (operands === undefined) {
          context.report({ node, messageId: 'fallbackLogAnnotation' });
          return;
        }
        const { body, attributes } = operands;
        if (hasPendingInnerUse(asNode(body), bindings, true)) {
          context.report({ node, messageId: 'pendingInner' });
          return;
        }
        const query = queryOf(body, coreOf, undefined, record);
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

      const standalone = (node: Node, record: NodeRecord): boolean => {
        const fn = parentOf(record);
        const typeNode = loggerReturnType(fn, record);
        const typeName = typeNode === undefined ? undefined : childOf(typeNode, 'typeName');
        if (fn === undefined || typeNode === undefined || typeName === undefined) return false;
        const named = resolveEffectMember(asNode(typeName), bindings);
        if (named?.module !== 'Logger' || named.member !== 'Logger') return false;
        const [typeStart, typeEnd] = rangeOf(typeNode);
        const [, bodyEnd] = rangeOf(record);
        const arrow = context.sourceCode.getTokenBefore(asNode(record), {
          filter: (token) => token.value === '=>',
        });
        const block = standaloneLoggerBlock(
          context.sourceCode,
          record,
          lineIndent(context.sourceCode, record),
          lineIndent(context.sourceCode, fn),
        );
        if (block === undefined || arrow === null) return false;
        const between = context.sourceCode.text.slice(typeEnd, arrow.range[1]);
        context.report({
          node,
          messageId: 'autoLogger',
          fix: fixOf([typeStart, bodyEnd], `${LOGGER_TYPE}${between} ${block}`),
        });
        return true;
      };

      const isProvideDeps = (call: NodeRecord): boolean => {
        const { deps, parent } = outermostDeps(call);
        const callee = parent?.['type'] === 'CallExpression' ? callableCallee(parent) : undefined;
        if (parent === undefined || callee === undefined) return false;
        const used = resolveEffectMember(asNode(callee), bindings);
        const args = nodesOf(parent['arguments']);
        const isDeps = args.length === 1 ? args[0] === deps : args[1] === deps;
        return used?.module === 'Effect' && used.member === 'provide' && isDeps;
      };

      const outermostDeps = (
        call: NodeRecord,
      ): { readonly deps: NodeRecord; readonly parent: NodeRecord | undefined } => {
        let deps = call;
        let parent = parentOf(deps);
        while (
          parent !== undefined &&
          listOf(parent['arguments']).includes(deps) &&
          LAYER_MERGE_MEMBERS.has(layerCallMember(parent, bindings) ?? '')
        ) {
          deps = parent;
          parent = parentOf(deps);
        }
        return { deps, parent };
      };

      const layerFactory = (record: NodeRecord): string | undefined => {
        const make = soleLoggerCall(record);
        const callee = make?.['callee'];
        if (make === undefined || !isRecord(callee)) return undefined;
        const resolved = resolveEffectMember(asNode(callee), bindings);
        if (resolved?.member === 'make') {
          return loggerFactory(
            context.sourceCode,
            make,
            lineIndent(context.sourceCode, record),
            isProvideDeps(record),
          );
        }
        if (callee['type'] === 'Identifier' && resolved === undefined) {
          return `{ log: ${isProvideDeps(record) ? '' : '() => '}${context.sourceCode.getText(asNode(make))} }`;
        }
        return undefined;
      };

      const loggerCall = (node: Node, record: NodeRecord, use: EffectMember): void => {
        if (use.member === 'make') {
          if (!isLayerMake(record) && !standalone(node, record)) {
            context.report({ node, messageId: 'fallbackLogger' });
          }
          return;
        }
        if (use.member !== 'layer') return;
        const factory = layerFactory(record);
        if (factory === undefined) context.report({ node, messageId: 'fallbackLogger' });
        else replaceCall(node, record, 'autoLogger', factory);
      };

      const effectCall = (node: Node, record: NodeRecord, member: string): void => {
        if (LEVEL_OF[member] !== undefined) logCall(node, record, member);
        else if (member === 'annotateLogs') annotate(node, record);
        else if (member === 'withLogSpan')
          context.report({ node, messageId: 'fallbackLogAnnotation' });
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
        effectCall(node, record, use.member);
      };

      return {
        Program(program: Node): void {
          groups = new WeakMap();
          if (!isProgramNode(program)) return;
          bindings = collectBindingsWithGlobals(context.sourceCode, program);
        },
        CallExpression: checkCall,
      };
    },
  }),
);
