import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

export function compatRule(ruleId: string, marker: string): YagniRule {
  return defineYagniRule({
    name: ruleId,
    meta: {
      type: 'problem',
      docs: { description: 'Reports a kept Effect behaviour marked for compatibility.' },
      messages: messagesOf(ruleId),
      schema: [],
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program() {
        if (marker === '') return;
        for (const comment of context.sourceCode.getAllComments()) {
          const offset = comment.value.indexOf(marker);
          if (offset < 0) continue;
          let from = offset;
          while (from < comment.value.length) {
            const at = comment.value.indexOf(marker, from);
            if (at < 0) break;
            const start = context.sourceCode.getLocFromIndex(comment.range[0] + 2 + at);
            const end = context.sourceCode.getLocFromIndex(
              comment.range[0] + 2 + at + marker.length,
            );
            context.report({ messageId: 'compat', loc: { start, end } });
            from = at + marker.length;
          }
        }
      },
    }),
  });
}
