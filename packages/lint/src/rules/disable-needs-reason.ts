import type { Comment, Location, Ranged, SourceCode } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { hasReason } from './no-comments/directives.ts';

const LINT_DISABLE: RegExp = Object.freeze(
  /^(?:eslint|oxlint|rslint)-disable(?:-next-line|-line)?(?=\s|$)/,
);

const REASON_MARK: RegExp = Object.freeze(/\s--(?:\s|$)/);

const RULE_NAME: RegExp = Object.freeze(/[^\s,]/);

const BEFORE_LINE_START = -1;

type ReportTarget = Ranged & { readonly loc: Location };

function namesRule(text: string): boolean {
  const directive = LINT_DISABLE.exec(text)?.[0] ?? '';
  const rest = text.slice(directive.length);
  const mark = REASON_MARK.exec(rest);
  return RULE_NAME.test(mark === null ? rest : rest.slice(0, mark.index));
}

function targetOf(comment: Comment, sourceCode: SourceCode): ReportTarget {
  const start = sourceCode.getLocFromIndex(comment.range[0]);
  const end = sourceCode.getLocFromIndex(comment.range[1]);
  return {
    range: comment.range,
    loc: { start: { line: start.line, column: BEFORE_LINE_START }, end },
  };
}

export const disableNeedsReasonRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'disable-needs-reason',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a lint disable comment without a rule name or a reason.' },
      messages: messagesOf('disable-needs-reason'),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(): void {
        const { sourceCode } = context;
        for (const comment of sourceCode.getAllComments()) {
          const text = comment.value.trim();
          if (!LINT_DISABLE.test(text)) continue;
          const node = targetOf(comment, sourceCode);
          if (!namesRule(text)) context.report({ node, messageId: 'needsRule' });
          if (!hasReason(text)) context.report({ node, messageId: 'needsReason' });
        }
      },
    }),
  }),
);
