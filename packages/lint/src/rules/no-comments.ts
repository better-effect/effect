import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { DEFAULT_NO_COMMENTS_OPTIONS } from './no-comments/options.ts';

export const noCommentsRule: YagniRule = defineYagniRule({
  name: 'no-comments',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          publicExports: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string' } },
          },
        },
        additionalProperties: false,
      },
    ],
    docs: {
      description:
        'Report comments that are not workaround links, directives with a reason or DL-217 doc blocks.',
    },
    messages: {
      comment:
        'This comment is not a workaround link or a tool directive, and our code carries no other comments. Fix: Delete it and say the same in a name, a type or a test title; keep only a "// workaround: <https URL or #issue>" line for a known bug',
      workaroundTarget:
        'This workaround comment is not exactly "workaround: <https URL or #issue>". Fix: Write "// workaround: <https URL or #issue>" and nothing else on the line',
      directiveReason:
        'This tool directive gives no reason. Fix: Add " -- <why the rule or the type error does not apply here>" after it, or remove the directive',
      docNotPublic:
        'This doc comment is not on an exported declaration of the public entry. Fix: Delete it; internal code, members and bodies carry no doc comments (DL-217)',
      docShape:
        'This doc comment of a public export is not one summary sentence, optional @deprecated or @internal, and one @see link: {{problem}}. Fix: Write one summary sentence and "@see <https link to the doc page>"; move examples and other prose to the doc page',
    },
  },
  defaultOptions: [DEFAULT_NO_COMMENTS_OPTIONS],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
