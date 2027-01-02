import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf, nodesOf, span } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames, enclosingFunction, isOpBody, accessOfParam } from '../kit/core-ops.ts';
import type { CoreNames, OpContextAccess } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { someOutsideFunctions } from '../kit/scan.ts';
import { messagesOf } from '../catalogue.ts';
import { childOf, listOf } from '../kit/node-guards.ts';

export interface CheckSignalInLoopsOptions {
  readonly includeForOf: boolean;
}

export const DEFAULT_INCLUDE_FOR_OF = false;

export const DEFAULT_CHECK_SIGNAL_IN_LOOPS_OPTIONS: CheckSignalInLoopsOptions = Object.freeze({
  includeForOf: DEFAULT_INCLUDE_FOR_OF,
});

export const checkSignalInLoopsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'check-signal-in-loops',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { includeForOf: { type: 'boolean' } },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report a loop in an op that cannot be interrupted by a cancel.' },
      messages: messagesOf('check-signal-in-loops'),
    },
    defaultOptions: [DEFAULT_CHECK_SIGNAL_IN_LOOPS_OPTIONS],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      let includeForOf = DEFAULT_INCLUDE_FOR_OF;

      const isChecked = (loop: NodeRecord, signal: OpContextAccess | undefined): boolean =>
        someOutsideFunctions(loop, (node) => {
          if (node['type'] === 'AwaitExpression') return true;
          if (node['type'] === 'ForOfStatement' && node['await'] === true) return true;
          if (signal === undefined) return false;
          if (signal.kind === 'destructured') {
            return node['type'] === 'Identifier' && node['name'] === signal.name;
          }
          return (
            node['type'] === 'MemberExpression' &&
            context.sourceCode.getText(asNode(node)) === signal.text
          );
        });

      const suggestionFor = (
        loop: NodeRecord,
        body: NodeRecord,
        signal: OpContextAccess,
      ): {
        readonly messageId: string;
        readonly fix: (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']>;
      } => {
        const check = `${signal.text}.throwIfAborted();`;
        const text = context.sourceCode.text;
        const [bodyStart, bodyEnd] = span(body);
        if (body['type'] !== 'BlockStatement') {
          const [loopStart] = rangeOf(loop);
          const lineStart = text.lastIndexOf('\n', loopStart - 1) + 1;
          const indent = /^[ \t]*/.exec(text.slice(lineStart, loopStart))?.[0] ?? '';
          const old = text.slice(bodyStart, bodyEnd);
          return {
            messageId: 'throwIfAborted',
            fix: (fixer) =>
              fixer.replaceTextRange(
                [bodyStart, bodyEnd],
                `{\n${indent}  ${check}\n${indent}  ${old}\n${indent}}`,
              ),
          };
        }
        const first = nodesOf(body['body'])[0];
        if (first === undefined) {
          return {
            messageId: 'throwIfAborted',
            fix: (fixer) => fixer.replaceTextRange([bodyStart, bodyEnd], `{ ${check} }`),
          };
        }
        const [firstStart] = rangeOf(first);
        const between = text.slice(bodyStart + 1, firstStart);
        const lineBreak = between.lastIndexOf('\n');
        const insertion = lineBreak < 0 ? `${check} ` : `${check}\n${between.slice(lineBreak + 1)}`;
        return {
          messageId: 'throwIfAborted',
          fix: (fixer) => fixer.insertTextBeforeRange([firstStart, firstStart], insertion),
        };
      };

      const judge = (node: Node): void => {
        const loop = asRecord(node);
        const fn = enclosingFunction(loop);
        if (fn === undefined || !isOpBody(fn, names)) return;
        const first = listOf(fn['params'])[0];
        const signal = isRecord(first) ? accessOfParam(first, 'signal') : undefined;
        if (isChecked(loop, signal)) return;
        const body = childOf(loop, 'body');
        context.report({
          node,
          messageId: 'loopIgnoresSignal',
          ...(signal === undefined || body === undefined
            ? {}
            : { suggest: [suggestionFor(loop, body, signal)] }),
        });
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [CheckSignalInLoopsOptions]>(context, [
            DEFAULT_CHECK_SIGNAL_IN_LOOPS_OPTIONS,
          ]);
          includeForOf = options.includeForOf;
        },
        Program(program: Node): void {
          names = coreNames(program);
        },
        WhileStatement: judge,
        DoWhileStatement: judge,
        ForStatement: judge,
        ForOfStatement(node: Node): void {
          if (includeForOf && asRecord(node)['await'] !== true) judge(node);
        },
        ForInStatement(node: Node): void {
          if (includeForOf) judge(node);
        },
      };
    },
  }),
);
