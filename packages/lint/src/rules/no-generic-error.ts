import type { Definition, Node, Reference, Scope } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isTestFile } from '../kit/test-file.ts';
import { scopeAt } from '../kit/node-guards.ts';

const GENERIC_ERROR_NAME = 'Error';

export const PLATFORM_ERROR_CLASSES: ReadonlySet<string> = new Set();

const TYPE_DEFINITIONS: ReadonlySet<string> = new Set(['Type']);

const bindsValue = (definition: Definition): boolean => !TYPE_DEFINITIONS.has(definition.type);

function referenceTo(identifier: unknown, innermost: Scope | null): Reference | undefined {
  for (let scope: Scope | null = innermost; scope !== null; scope = scope.upper) {
    const found = scope.references.find(
      (candidate: Reference) => candidate.identifier === identifier,
    );
    if (found !== undefined) return found;
  }
  return undefined;
}

export const noGenericErrorRule: YagniRule = Object.freeze(
  defineYagniRule({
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

      const isGlobalError = (callee: unknown): callee is NodeRecord => {
        if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
        if (callee['name'] !== GENERIC_ERROR_NAME) return false;
        const scope = scopeAt(context.sourceCode, callee);
        const reference = referenceTo(callee, scope);
        if (reference === undefined) return false;
        return reference.resolved?.defs.some(bindsValue) !== true;
      };

      const check = (node: Node): void => {
        if (exempt) return;
        if (!isGlobalError(asRecord(node)['callee'])) return;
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
  }),
);
