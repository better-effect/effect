import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { createCoreImports } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

type Mode = 'abort' | 'join';

/** The two exits a suggestion can state, in the order the suggestions are offered. */
const MODES: readonly { readonly mode: Mode; readonly messageId: string }[] = Object.freeze([
  Object.freeze({ mode: 'abort', messageId: 'addOnExitAbort' }),
  Object.freeze({ mode: 'join', messageId: 'addOnExitJoin' }),
]);

function keyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key) || property['computed'] === true) return undefined;
  const name = key['name'] ?? key['value'];
  return typeof name === 'string' ? name : undefined;
}

/** Requires every core `scope(...)` call to state `onExit`. */
export const explicitScopeExitRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'explicit-scope-exit',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [],
      docs: {
        description: 'Require every `scope(...)` call to state `onExit` (`abort` or `join`).',
      },
      messages: messagesOf('explicit-scope-exit'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const core = createCoreImports(context);

      /** Fix inserting the exit into an options literal that has no `onExit` and no spread. */
      const fixObject = (
        options: NodeRecord,
        mode: Mode,
        fixer: Fixer,
      ): ReturnType<Fixer['insertTextAfterRange']> => {
        const text = context.sourceCode.text;
        const [start, end] = rangeOf(options);
        const properties = options['properties'] as readonly NodeRecord[];
        const first = properties[0];
        const entry = `onExit: '${mode}'`;
        if (first === undefined) return fixer.replaceTextRange([start, end], `{ ${entry} }`);
        const [firstStart] = rangeOf(first);
        const lineStart = text.lastIndexOf('\n', firstStart - 1) + 1;
        const multiLine = text.slice(start, firstStart).includes('\n');
        const indent = text.slice(lineStart, firstStart);
        return fixer.insertTextBeforeRange(
          [firstStart, firstStart],
          multiLine ? `${entry},\n${indent}` : `${entry}, `,
        );
      };

      return {
        Program(program: Node): void {
          core.read(program);
        },
        CallExpression(node: Node): void {
          const call = asRecord(node);
          if (core.memberOf(call['callee']) !== 'scope') return;
          const args = Array.isArray(call['arguments'])
            ? (call['arguments'] as readonly unknown[])
            : [];
          const body = args[0];
          const options = args[1];
          if (!isRecord(body)) {
            context.report({ node, messageId: 'missingOnExit' });
            return;
          }
          if (options === undefined) {
            const [, bodyEnd] = rangeOf(body);
            context.report({
              node,
              messageId: 'missingOnExit',
              suggest: MODES.map(({ mode, messageId }) => ({
                messageId,
                fix: (fixer: Fixer) =>
                  fixer.insertTextAfterRange([bodyEnd, bodyEnd], `, { onExit: '${mode}' }`),
              })),
            });
            return;
          }
          if (!isRecord(options) || options['type'] !== 'ObjectExpression') return;
          const properties = options['properties'] as readonly NodeRecord[];
          const decided = properties.some(
            (property) => property['type'] === 'SpreadElement' || keyName(property) === 'onExit',
          );
          if (decided) return;
          context.report({
            node: asNode(call),
            messageId: 'missingOnExit',
            suggest: MODES.map(({ mode, messageId }) => ({
              messageId,
              fix: (fixer: Fixer) => fixObject(options, mode, fixer),
            })),
          });
        },
      };
    },
  }),
);
