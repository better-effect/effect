import type { Fixer, Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import {
  LEASE_METHODS,
  PERMIT_METHODS,
  RESOURCE_FACTORIES,
  createHandleMatcher,
} from '../kit/handles.ts';
import type { HandleMatcher } from '../kit/handles.ts';
import { messagesOf } from '../catalogue.ts';

export { LEASE_METHODS, PERMIT_METHODS, RESOURCE_FACTORIES };

type Keyword = 'await using' | 'using';

/** Expression wrappers that keep an identifier flowing to the same destination. */
const PASS_THROUGH: ReadonlySet<string> = new Set([
  'ObjectExpression',
  'ArrayExpression',
  'SpreadElement',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
]);

/** One step of the walk up from a use: true or false ends it with that answer, undefined keeps climbing. */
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

/** True when the use of the identifier hands the handle out of its block (return, yield, member store). */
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

/** Reports a resource, lease or permit bound without `using`, and rewrites the safe cases. */
export const requireUsingRule: YagniRule = defineYagniRule({
  name: 'require-using',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: { description: 'Require `using` / `await using` for resources, leases and permits.' },
    messages: messagesOf('require-using'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let matcher: HandleMatcher | undefined;

    /** Keyword that releases the acquisition in `init`, or undefined when it is not an acquisition. */
    const keywordOf = (init: unknown): Keyword | undefined => {
      const kind = matcher?.acquisitionKind(init);
      if (kind === undefined) return undefined;
      return kind === 'permit' ? 'using' : 'await using';
    };

    const handleEscapes = (declarator: NodeRecord): boolean =>
      context.sourceCode
        .getDeclaredVariables(
          declarator as unknown as Parameters<typeof context.sourceCode.getDeclaredVariables>[0],
        )
        .some((variable) =>
          variable.references.some((reference) => {
            const identifier = reference.identifier as unknown as NodeRecord;
            return identifier !== declarator['id'] && escapes(identifier);
          }),
        );

    /** A lone declarator that binds one identifier whose handle does not escape. */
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
        const declarators = declaration['declarations'] as readonly NodeRecord[];
        const keywords = declarators.map((declarator) => keywordOf(declarator['init']));
        if (keywords.every((keyword) => keyword === undefined)) return;
        const keyword = keywords[0];
        const fixable = kind === 'const' && keyword !== undefined && isFixable(declarators);
        const [start] = rangeOf(declaration);
        context.report({
          node,
          messageId: 'requireUsing',
          ...(fixable
            ? {
                fix: (fixer: Fixer) =>
                  fixer.replaceTextRange([start, start + 'const'.length], keyword),
              }
            : {}),
        });
      },
    };
  },
});
