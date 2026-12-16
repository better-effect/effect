import type { Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, childNodes, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { acquiredBindings, createHandleMatcher } from '../kit/handles.ts';
import type { HandleMatcher } from '../kit/handles.ts';
import { declaredVariablesAt } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

export const DEFAULT_RELEASE_METHODS: readonly string[] = Object.freeze([
  'release',
  'dispose',
  '[Symbol.dispose]',
  '[Symbol.asyncDispose]',
]);

export interface NoManualReleaseOptions {
  readonly methods?: readonly string[];
}

function invokedMethod(callee: NodeRecord, text: string): string | undefined {
  const property = callee['property'];
  if (callee['type'] !== 'MemberExpression' || !isRecord(property)) return undefined;
  if (callee['computed'] !== true) {
    return property['type'] === 'Identifier' ? String(property['name']) : undefined;
  }
  const [start, end] = rangeOf(property);
  return `[${text.slice(start, end)}]`;
}

function wholeStatement(call: NodeRecord): NodeRecord | undefined {
  let current = call;
  let parent = parentOf(current);
  while (
    parent !== undefined &&
    (parent['type'] === 'ChainExpression' || parent['type'] === 'AwaitExpression')
  ) {
    current = parent;
    parent = parentOf(current);
  }
  return parent?.['type'] === 'ExpressionStatement' ? parent : undefined;
}

function deletionRange(text: string, statement: NodeRecord): [number, number] {
  const [start, end] = rangeOf(statement);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const lineEnd = newline === -1 ? text.length : newline;
  const alone =
    /^[ \t]*$/.test(text.slice(lineStart, start)) && /^[ \t\r]*$/.test(text.slice(end, lineEnd));
  if (!alone) return [start, end];
  return [lineStart, newline === -1 ? lineEnd : newline + 1];
}

export const noManualReleaseRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-manual-release',
    meta: {
      type: 'suggestion',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { methods: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report a manual release of a lease, permit or resource handle.' },
      messages: messagesOf('no-manual-release'),
    },
    defaultOptions: [{ methods: DEFAULT_RELEASE_METHODS }],
    createOnce: (context) => {
      let methods: readonly string[] = DEFAULT_RELEASE_METHODS;
      return {
        before(): void {
          const [options] = readOptions<readonly [NoManualReleaseOptions]>(context, [
            { methods: DEFAULT_RELEASE_METHODS },
          ]);
          methods = options.methods ?? DEFAULT_RELEASE_METHODS;
        },
        Program(program: Node): void {
          const matcher: HandleMatcher = createHandleMatcher(context, asRecord(program));
          const text = context.sourceCode.text;
          const usesOf = (declarator: NodeRecord, id: NodeRecord): readonly NodeRecord[] =>
            declaredVariablesAt(context.sourceCode, declarator)
              .flatMap((variable) => variable.references)
              .map((reference) => asRecord(reference.identifier))
              .filter((identifier) => identifier !== id);
          const visit = (declaration: NodeRecord): void => {
            const kind = declaration['kind'];
            for (const { declarator, id } of acquiredBindings(declaration, matcher)) {
              for (const identifier of usesOf(declarator, id)) {
                reportIfManual(identifier, kind === 'using' || kind === 'await using');
              }
            }
          };
          const methodCallOn = (
            identifier: NodeRecord,
          ): { readonly call: NodeRecord; readonly member: NodeRecord } | undefined => {
            const member = parentOf(identifier);
            if (member?.['object'] !== identifier) return undefined;
            const call = parentOf(member);
            if (call?.['type'] !== 'CallExpression' || call['callee'] !== member) return undefined;
            return { call, member };
          };
          const reportIfManual = (identifier: NodeRecord, owned: boolean): void => {
            const invocation = methodCallOn(identifier);
            if (invocation === undefined) return;
            const { call, member } = invocation;
            const name = invokedMethod(member, text);
            if (name === undefined || !methods.includes(name)) return;
            const statement = owned ? wholeStatement(call) : undefined;
            const range = statement === undefined ? undefined : deletionRange(text, statement);
            context.report({
              node: asNode(call),
              messageId: 'manualRelease',
              ...(range === undefined
                ? {}
                : {
                    suggest: [
                      {
                        messageId: 'removeManualRelease',
                        fix: (fixer: Fixer) => fixer.removeRange(range),
                      },
                    ],
                  }),
            });
          };
          const walk = (node: NodeRecord): void => {
            if (node['type'] === 'VariableDeclaration') visit(node);
            for (const child of childNodes(node)) walk(child);
          };
          walk(asRecord(program));
        },
      };
    },
  }),
);
