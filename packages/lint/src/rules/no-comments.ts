import type { Comment, Fixer } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { deletionRange, followsToolComment, isToolComment } from './no-comments/deletion.ts';
import {
  directiveOf,
  hasReason,
  isWorkaround,
  startsWorkaround,
} from './no-comments/directives.ts';
import { docShapeFinding, isDocBlock } from './no-comments/doc-shape.ts';
import { DEFAULT_NO_COMMENTS_OPTIONS } from './no-comments/options.ts';
import type { NoCommentsOptions } from './no-comments/options.ts';
import { attachedDocStarts, publicNamesOf } from './no-comments/public-names.ts';

interface Finding {
  readonly messageId: string;
  readonly data?: Readonly<Record<string, string>>;
}

function judgeDoc(comment: Comment, attached: boolean): Finding | undefined {
  if (!attached) return { messageId: 'docNotPublic' };
  const found = docShapeFinding(comment.value);
  return found === undefined
    ? undefined
    : { messageId: found.messageId, data: { problem: found.problem } };
}

function judgeDirective(text: string): Finding | undefined {
  const kind = directiveOf(text);
  if (kind === undefined) return { messageId: 'comment' };
  return kind === 'enable' || hasReason(text) ? undefined : { messageId: 'directiveReason' };
}

function judge(comment: Comment, attached: boolean): Finding | undefined {
  if (comment.type === 'Shebang') return undefined;
  if (isDocBlock(comment)) return judgeDoc(comment, attached);
  if (isWorkaround(comment)) return undefined;
  if (startsWorkaround(comment.value)) return { messageId: 'workaroundTarget' };
  return judgeDirective(comment.value);
}

function deletionOf(
  text: string,
  comment: Comment,
  previous: Comment | undefined,
  messageId: string,
): readonly [number, number] | undefined {
  const banned = messageId === 'comment' || messageId === 'docNotPublic';
  if (!banned || isToolComment(comment.value)) return undefined;
  if (followsToolComment(text, comment.range[0], previous)) return undefined;
  return deletionRange(text, comment.range);
}

export const noCommentsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-comments',
    meta: {
      type: 'problem',
      fixable: 'code',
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
      messages: messagesOf('no-comments'),
    },
    defaultOptions: [DEFAULT_NO_COMMENTS_OPTIONS],
    createOnce: (context) => {
      let publicNames: ReadonlySet<string> = new Set();
      return {
        before(): void {
          const [options] = readOptions<readonly [NoCommentsOptions]>(context, [
            DEFAULT_NO_COMMENTS_OPTIONS,
          ]);
          publicNames = publicNamesOf(options, context.filename);
        },
        Program(program): void {
          const { sourceCode } = context;
          const attached = attachedDocStarts(program, sourceCode, publicNames);
          const comments = sourceCode.getAllComments();
          for (const [index, comment] of comments.entries()) {
            const found = judge(comment, attached.has(comment.range[0]));
            if (found === undefined) continue;
            const { messageId, data } = found;
            const start = sourceCode.getLocFromIndex(comment.range[0]);
            const end = sourceCode.getLocFromIndex(comment.range[1]);
            const deletion = deletionOf(sourceCode.text, comment, comments[index - 1], messageId);
            context.report({
              loc: { start, end },
              messageId,
              data,
              ...(deletion === undefined
                ? {}
                : { fix: (fixer: Fixer) => fixer.removeRange([deletion[0], deletion[1]]) }),
            });
          }
        },
      };
    },
  }),
);
