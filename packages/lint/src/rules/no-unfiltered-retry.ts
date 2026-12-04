import type { Node } from '@oxlint/plugins';
import { asNode } from '../kit/ast.ts';
import { importedCallsOf } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { setsNoneOf } from '../kit/options.ts';
import { messagesOf } from '../catalogue.ts';

/** Option key of `retry` that filters the failures worth retrying. */
export const RETRY_FILTER_KEY = 'retryOnError';

/** Reports a `retry` call that sets no `retryOnError` filter. */
export const noUnfilteredRetryRule: YagniRule = defineYagniRule({
  name: 'no-unfiltered-retry',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a retry that does not filter failures with retryOnError.' },
    messages: messagesOf('no-unfiltered-retry'),
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(program: Node): void {
      for (const call of importedCallsOf(context, program, 'retry')) {
        if (setsNoneOf(call, 1, [RETRY_FILTER_KEY])) {
          context.report({ node: asNode(call), messageId: 'unfilteredRetry' });
        }
      }
    },
  }),
});
