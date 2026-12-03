import type { Definition, Node, Reference, Scope, SourceCode } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isTestFile } from '../kit/test-file.ts';

/** The global constructor this rule judges. */
const GENERIC_ERROR_NAME = 'Error';

/**
 * The definition type typescript-eslint gives to an `interface` or a `type` alias. `@oxlint/plugins` leaves it out of
 * its `DefinitionType` union, because it only models the value kinds.
 */
const TYPE_DEFINITION = 'Type';

/** True when the definition creates a runtime binding; an `interface` or `type` alias creates none. */
const bindsValue = (definition: Definition): boolean =>
  (definition.type as string) !== TYPE_DEFINITION;

/**
 * The reference the scope analysis made for this identifier. It can sit outside the innermost scope of the node: a
 * `switch` discriminant and a decorator are read before the scope of their statement or class opens.
 */
function referenceTo(identifier: unknown, innermost: Scope): Reference | undefined {
  for (let scope: Scope | null = innermost; scope !== null; scope = scope.upper) {
    const found = scope.references.find(
      (candidate: Reference) => (candidate.identifier as unknown) === identifier,
    );
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Reports a bare `Error` that non-test code builds, so that app errors get a class with a name (DL-122). */
export const noGenericErrorRule: YagniRule = defineYagniRule({
  name: 'no-generic-error',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report a bare Error built in non-test code; declare a NamedError class instead.',
    },
    messages: messagesOf('no-generic-error'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let exempt = false;

    /** True when the callee is the identifier `Error` and no value binding of that name hides the global. */
    const isGlobalError = (callee: unknown): callee is NodeRecord => {
      if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
      if (callee['name'] !== GENERIC_ERROR_NAME) return false;
      const scope = context.sourceCode.getScope(
        asNode(callee) as Parameters<SourceCode['getScope']>[0],
      );
      const reference = referenceTo(callee, scope);
      if (reference === undefined) return false;
      // An unresolved reference is the global itself. A resolved one is shadowed only by a definition that binds a value.
      return reference.resolved === null || !reference.resolved.defs.some(bindsValue);
    };

    const check = (node: Node): void => {
      if (exempt) return;
      if (!isGlobalError((node as unknown as NodeRecord)['callee'])) return;
      context.report({ node, messageId: 'genericError' });
    };

    return {
      before(): void {
        exempt = isTestFile(context.filename);
      },
      NewExpression: check,
      CallExpression: check,
    };
  },
});
