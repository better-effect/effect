import type { Node, SourceCode } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { lookupVariable } from '../kit/core-callee.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isTestFile } from '../kit/test-file.ts';

/** The global constructor this rule judges. */
const GENERIC_ERROR_NAME = 'Error';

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

    /** True when the callee is the identifier `Error` and no local binding of that name hides the global. */
    const isGlobalError = (callee: unknown): callee is NodeRecord => {
      if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
      if (callee['name'] !== GENERIC_ERROR_NAME) return false;
      const scope = context.sourceCode.getScope(
        asNode(callee) as Parameters<SourceCode['getScope']>[0],
      );
      const variable = lookupVariable(scope, GENERIC_ERROR_NAME);
      return variable === undefined || variable.defs.length === 0;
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
