import type { CreateOnceRule } from '@oxlint/plugins';

export const FILE_WIDE_DISABLE_PATTERN: Readonly<RegExp> =
  /^(?:eslint|oxlint|rslint)-disable(?:\s|$)/u;

export const FILE_WIDE_MESSAGE =
  'A file-wide disable directive stays on for code added later. Disable one line with a -next-line directive and a reason.';

export const noFileWideDisable: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow disable directives that are not limited to one line' },
    messages: { fileWide: FILE_WIDE_MESSAGE },
    schema: [],
  },
  createOnce(context) {
    return {
      Program(): void {
        const { sourceCode } = context;
        for (const comment of sourceCode.getAllComments()) {
          if (!FILE_WIDE_DISABLE_PATTERN.test(comment.value.trim())) continue;
          const start = sourceCode.getLocFromIndex(comment.range[0]);
          const end = sourceCode.getLocFromIndex(comment.range[1]);
          context.report({ loc: { start, end }, messageId: 'fileWide' });
        }
      },
    };
  },
};
