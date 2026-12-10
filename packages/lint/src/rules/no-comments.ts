import type { Comment, SourceCode } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { listOf } from '../kit/node-guards.ts';
import {
  directiveOf,
  hasReason,
  isWorkaround,
  startsWorkaround,
} from './no-comments/directives.ts';
import { docShapeProblem, isDocBlock } from './no-comments/doc-shape.ts';
import { DEFAULT_NO_COMMENTS_OPTIONS } from './no-comments/options.ts';
import type { NoCommentsOptions } from './no-comments/options.ts';
import { attachedDoc, publicNamesOf } from './no-comments/public-names.ts';

interface Finding {
  readonly messageId: string;
  readonly data?: Readonly<Record<string, string>>;
}

function judgeDoc(comment: Comment, attached: boolean): Finding | undefined {
  if (!attached) return { messageId: 'docNotPublic' };
  const problem = docShapeProblem(comment.value);
  return problem === undefined ? undefined : { messageId: 'docShape', data: { problem } };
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

function attachedStarts(
  statements: readonly NodeRecord[],
  sourceCode: SourceCode,
  names: ReadonlySet<string>,
): ReadonlySet<number> {
  const starts = statements.flatMap((statement, index) => {
    const doc = attachedDoc(statement, statements[index - 1], sourceCode, names);
    return doc === undefined ? [] : [doc.range[0]];
  });
  return new Set(starts);
}

export const noCommentsRule: YagniRule = Object.freeze(
  defineYagniRule({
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
          const body = asRecord(program)['body'];
          const statements = listOf(body).filter(isRecord);
          const attached = attachedStarts(statements, sourceCode, publicNames);
          for (const comment of sourceCode.getAllComments()) {
            const found = judge(comment, attached.has(comment.range[0]));
            if (found === undefined) continue;
            const start = sourceCode.getLocFromIndex(comment.range[0]);
            const end = sourceCode.getLocFromIndex(comment.range[1]);
            context.report({ loc: { start, end }, messageId: found.messageId, data: found.data });
          }
        },
      };
    },
  }),
);
