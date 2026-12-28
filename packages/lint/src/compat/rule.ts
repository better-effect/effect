import { messagesOf } from '../catalogue.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

function startsOf(text: string, marker: string): readonly number[] {
  if (marker === '') return [];
  const starts: number[] = [];
  let at = text.indexOf(marker);
  while (at !== -1) {
    starts.push(at);
    at = text.indexOf(marker, at + marker.length);
  }
  return starts;
}

export const compatRule = (ruleId: string, marker: string): YagniRule =>
  defineYagniRule({
    name: ruleId,
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a kept Effect behaviour by its compat marker.' },
      messages: messagesOf(ruleId),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(): void {
        const { sourceCode } = context;
        for (const { range } of sourceCode.getAllComments()) {
          const [open, close] = range;
          for (const at of startsOf(sourceCode.text.slice(open, close), marker)) {
            const start = sourceCode.getLocFromIndex(open + at);
            const end = sourceCode.getLocFromIndex(open + at + marker.length);
            context.report({ loc: { start, end }, messageId: 'compat' });
          }
        }
      },
    }),
  });
