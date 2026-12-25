import type { Fixer, Node } from '@oxlint/plugins';
import { asRecord, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { createHandleMatcher } from '../kit/handles.ts';
import type { HandleMatcher } from '../kit/handles.ts';
import { declaredVariablesAt } from '../kit/node-guards.ts';
import { messagesOf } from '../catalogue.ts';

type Keyword = 'await using' | 'using';

const PASS_THROUGH: ReadonlySet<string> = new Set([
  'ObjectExpression',
  'ArrayExpression',
  'SpreadElement',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
]);

function escapeStep(parent: NodeRecord, child: NodeRecord): boolean | undefined {
  const type = String(parent['type']);
  if (type === 'ReturnStatement' || type === 'YieldExpression') return true;
  if (type === 'ArrowFunctionExpression') return parent['body'] === child;
  if (type === 'AssignmentExpression') {
    const left = parent['left'];
    return parent['right'] === child && isRecord(left) && left['type'] === 'MemberExpression';
  }
  if (type === 'Property') return parent['value'] === child ? undefined : false;
  return PASS_THROUGH.has(type) ? undefined : false;
}

function escapes(identifier: NodeRecord): boolean {
  let child = identifier;
  let parent = parentOf(child);
  while (parent !== undefined) {
    const answer = escapeStep(parent, child);
    if (answer !== undefined) return answer;
    child = parent;
    parent = parentOf(child);
  }
  return false;
}

export const noUndisposedHandleRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-undisposed-handle',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: { description: 'Require `using` / `await using` for resources, leases and permits.' },
      messages: messagesOf('no-undisposed-handle'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let matcher: HandleMatcher | undefined;

      const keywordOf = (init: unknown): Keyword | undefined => {
        const kind = matcher?.acquisitionKind(init);
        if (kind === undefined) return undefined;
        return kind === 'permit' ? 'using' : 'await using';
      };

      const handleEscapes = (declarator: NodeRecord): boolean =>
        declaredVariablesAt(context.sourceCode, declarator).some((variable) =>
          variable.references.some((reference) => {
            const identifier = asRecord(reference.identifier);
            return identifier !== declarator['id'] && escapes(identifier);
          }),
        );

      const isFixable = (declarators: readonly NodeRecord[]): boolean => {
        const [declarator] = declarators;
        const id = declarator?.['id'];
        return (
          declarators.length === 1 &&
          isRecord(id) &&
          id['type'] === 'Identifier' &&
          declarator !== undefined &&
          !handleEscapes(declarator)
        );
      };

      return {
        Program(program: Node): void {
          matcher = createHandleMatcher(context, asRecord(program));
        },
        VariableDeclaration(node: Node): void {
          const declaration = asRecord(node);
          const kind = declaration['kind'];
          if (kind !== 'const' && kind !== 'let' && kind !== 'var') return;
          const declarators = nodesOf(declaration['declarations']);
          const keywords = declarators.map((declarator) => keywordOf(declarator['init']));
          const messageKeyword = keywords.find((keyword) => keyword !== undefined);
          if (messageKeyword === undefined) return;
          const keyword = keywords[0];
          const fixable = kind === 'const' && keyword !== undefined && isFixable(declarators);
          const [start] = rangeOf(declaration);
          context.report({
            node,
            messageId: messageKeyword === 'using' ? 'requireUsing' : 'requireAwaitUsing',
            ...(fixable && keyword !== undefined
              ? {
                  fix: (fixer: Fixer) =>
                    fixer.replaceTextRange([start, start + 'const'.length], keyword),
                }
              : {}),
          });
        },
      };
    },
  }),
);
