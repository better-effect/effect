import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import { logStatementEdits, standaloneLogOp } from './migrate-resources-logging/log-port.ts';
import type { TextEdit } from './migrate-resources-logging/log-port.ts';
import { logDependencyEntry } from './migrate-resources-logging/logger.ts';
import {
  acquireUseReleaseOp,
  ensuringOp,
  resourceCall,
} from './migrate-resources-logging/resource.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const LOG_MEMBERS: ReadonlySet<string> = new Set([
  'log',
  'logInfo',
  'logWarning',
  'logError',
  'logDebug',
]);

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

/**
 * `yield* x`, including the way a parser reads it outside a generator body (`yield` is then an identifier and
 * `yield* x` the product `yield * x`), which is how snippets of a generator body arrive.
 */
function isDelegatingYield(node: NodeRecord | undefined): node is NodeRecord {
  if (node === undefined) return false;
  if (node['type'] === 'YieldExpression') return node['delegate'] === true;
  return (
    node['type'] === 'BinaryExpression' &&
    node['operator'] === '*' &&
    nameOf(node['left']) === 'yield'
  );
}

/** The declaration `const name = yield* <call>` or `const name = await use(<call>)`, when `call` is bound that way. */
function boundDeclaration(call: NodeRecord): NodeRecord | undefined {
  let wrapper = parentOf(call);
  if (wrapper?.['type'] === 'CallExpression' && nameOf(wrapper['callee']) === 'use') {
    wrapper = parentOf(wrapper);
    if (wrapper?.['type'] !== 'AwaitExpression') return undefined;
  } else if (!isDelegatingYield(wrapper)) {
    return undefined;
  }
  const declarator = parentOf(wrapper);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  return declarator?.['type'] === 'VariableDeclarator' &&
    declarator['init'] === wrapper &&
    nameOf(declarator['id']) !== undefined &&
    declaration?.['type'] === 'VariableDeclaration' &&
    (declaration['declarations'] as readonly unknown[]).length === 1
    ? declaration
    : undefined;
}

/** The statement `await use(<call>);` holding a log call, when it has that shape. */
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

/** Suggests resource, try/finally and log-port rewrites for Effect resource and logging code. */
export const migrateResourcesLoggingRule: YagniRule = defineYagniRule({
  name: 'migrate-resources-logging',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [],
    docs: {
      description:
        'Replace Effect resource management and logging with resource, try/finally and a log port.',
      url: guideUrl('resources'),
    },
    messages: {
      suggestResource:
        'Replace this acquire/release with `resource(...)` and `await using`; see `#resources`.',
      toResource: 'Rewrite into `resource(...)` bound with `await using`.',
      suggestEnsuring: 'Replace this `ensuring` with a try/finally; see `#resources`.',
      toTryFinally: 'Rewrite into a try/finally body.',
      suggestLog:
        'Replace this log call with the log port `deps.log(...)` (the level is dropped); see `#logging`.',
      toLogPort: 'Rewrite into a `deps.log(...)` call.',
      suggestLogger: 'Replace this logger layer with a `log` dependency; see `#logging`.',
      toLogDep: 'Rewrite into a `log` dependency entry.',
      manualResource: 'This resource scope has no automatic migration; see `#resources`.',
      manualLogging: 'This logging call has no automatic migration; see `#logging`.',
      manualReleaseExit: 'A release receives only the value, never the exit; see `#resources`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();

    const replace =
      (edits: readonly TextEdit[]) =>
      (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] =>
        edits.map((edit) => fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text));

    const suggestion = (
      node: Node,
      messageId: string,
      suggestionId: string,
      edits: readonly TextEdit[],
    ): void => {
      context.report({
        node,
        messageId,
        suggest: [{ messageId: suggestionId, fix: replace(edits) }],
      });
    };

    const checkResource = (node: Node, record: NodeRecord, member: string): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      const code = context.sourceCode;
      const callEdit = (text: string): readonly TextEdit[] => [{ range: rangeOf(record), text }];
      if (member === 'acquireUseRelease') {
        const result = acquireUseReleaseOp(code, bindings, args);
        if (result.kind === 'exit') context.report({ node, messageId: 'manualReleaseExit' });
        else if (result.kind === 'text') {
          suggestion(node, 'suggestResource', 'toResource', callEdit(result.text));
        } else context.report({ node, messageId: 'manualResource' });
      } else if (member === 'acquireRelease') {
        const declaration = boundDeclaration(record);
        const declarator = declaration?.['declarations'] as readonly NodeRecord[] | undefined;
        const binding = nameOf(declarator?.[0]?.['id']);
        const result = resourceCall(code, bindings, args, binding ?? 'resource');
        if (result.kind === 'exit') context.report({ node, messageId: 'manualReleaseExit' });
        else if (result.kind === 'text' && declaration !== undefined && binding !== undefined) {
          suggestion(node, 'suggestResource', 'toResource', [
            {
              range: rangeOf(declaration),
              text: `await using ${binding} = await use(${result.text});`,
            },
          ]);
        } else context.report({ node, messageId: 'manualResource' });
      } else if (member === 'ensuring') {
        const text = ensuringOp(code, bindings, args);
        if (text === undefined) context.report({ node, messageId: 'manualResource' });
        else suggestion(node, 'suggestEnsuring', 'toTryFinally', callEdit(text));
      } else context.report({ node, messageId: 'manualResource' });
    };

    const checkLog = (node: Node, record: NodeRecord): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      const [message] = args;
      if (args.length !== 1 || message === undefined || message['type'] === 'SpreadElement') {
        context.report({ node, messageId: 'manualLogging' });
        return;
      }
      const text = context.sourceCode.getText(asNode(message));
      const statement = awaitedStatement(record);
      const inOp =
        statement === undefined
          ? undefined
          : logStatementEdits(context.sourceCode, statement, text);
      suggestion(
        node,
        'suggestLog',
        'toLogPort',
        inOp ?? [{ range: rangeOf(record), text: standaloneLogOp(text) }],
      );
    };

    const checkLogger = (node: Node, record: NodeRecord, use: EffectMember): void => {
      const args = record['arguments'] as readonly NodeRecord[];
      if (use.member === 'make') {
        const array = parentOf(record);
        const layer = array === undefined ? undefined : parentOf(array);
        const owned =
          array?.['type'] === 'ArrayExpression' &&
          layer?.['type'] === 'CallExpression' &&
          isRecord(layer['callee']) &&
          resolveEffectMember(asNode(layer['callee']), bindings)?.member === 'layer';
        if (!owned) context.report({ node, messageId: 'manualLogging' });
        return;
      }
      const list = args[0];
      const elements = list?.['type'] === 'ArrayExpression' ? list['elements'] : undefined;
      const make: unknown =
        Array.isArray(elements) && elements.length === 1 ? elements[0] : undefined;
      const entry =
        args.length === 1 &&
        isRecord(make) &&
        make['type'] === 'CallExpression' &&
        isRecord(make['callee']) &&
        resolveEffectMember(asNode(make['callee']), bindings)?.member === 'make'
          ? logDependencyEntry(context.sourceCode, make)
          : undefined;
      if (entry === undefined) context.report({ node, messageId: 'manualLogging' });
      else suggestion(node, 'suggestLogger', 'toLogDep', [{ range: rangeOf(record), text: entry }]);
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module === 'Logger') checkLogger(node, record, use);
      else if (use?.module !== 'Effect') return;
      else if (LOG_MEMBERS.has(use.member)) checkLog(node, record);
      else if (use.member === 'annotateLogs' || use.member === 'withLogSpan') {
        context.report({ node, messageId: 'manualLogging' });
      } else if (
        ['acquireUseRelease', 'acquireRelease', 'ensuring', 'addFinalizer', 'scoped'].includes(
          use.member,
        )
      ) {
        checkResource(node, record, use.member);
      }
    };

    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: checkCall,
    };
  },
});
