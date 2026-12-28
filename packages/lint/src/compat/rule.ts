import type { Context } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

const COMMENT_PREFIX_LENGTH = 2;

function reportMarkers(context: Context, marker: string): void {
  if (marker === '') return;
  const { sourceCode } = context;
  for (const comment of sourceCode.getAllComments()) {
    const { value, range } = comment;
    const valueStart = range[0] + COMMENT_PREFIX_LENGTH;
    for (let at = value.indexOf(marker); at >= 0; at = value.indexOf(marker, at + marker.length)) {
      const start = sourceCode.getLocFromIndex(valueStart + at);
      const end = sourceCode.getLocFromIndex(valueStart + at + marker.length);
      context.report({ loc: { start, end }, messageId: 'compat' });
    }
  }
}

export const compatRule: (ruleId: string, marker: string) => YagniRule = (ruleId, marker) =>
  defineYagniRule({
    name: ruleId,
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a kept Effect behaviour until it is removed.' },
      messages: messagesOf(ruleId),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(): void {
        reportMarkers(context, marker);
      },
    }),
  });
