import type { Fixer, Node } from '@oxlint/plugins';
import { asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isMarker, rethrowEdits } from './no-empty-catch/rethrow.ts';
import type { BlockComment } from './no-empty-catch/rethrow.ts';

/** Options of `no-empty-catch`. */
export interface NoEmptyCatchOptions {
  /** A comment inside the block that starts with this text, followed by more text, makes the block intentional. */
  readonly allowMarker: string;
}

/** Default of `allowMarker`. */
export const DEFAULT_ALLOW_MARKER = 'intentional:';

/** Default options. */
export const DEFAULT_NO_EMPTY_CATCH_OPTIONS: NoEmptyCatchOptions = {
  allowMarker: DEFAULT_ALLOW_MARKER,
};

/** Reports an empty `catch` block and suggests rethrowing the caught error. */
export const noEmptyCatchRule: YagniRule = defineYagniRule({
  name: 'no-empty-catch',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { allowMarker: { type: 'string', minLength: 1 } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report an empty catch block that swallows the error.' },
    messages: {
      emptyCatch:
        'A `catch` block is empty or swallows the error, so the outcome is lost. Fix: handle the error (convert it with `recover` by tag), or rethrow it.',
      rethrow: 'The caught error is dropped. Fix: rethrow it with `throw` and the caught name.',
    },
  },
  defaultOptions: [DEFAULT_NO_EMPTY_CATCH_OPTIONS],
  createOnce: (context) => {
    let marker = DEFAULT_ALLOW_MARKER;

    return {
      before(): void {
        const [options] = readOptions<readonly [NoEmptyCatchOptions]>(context, [
          DEFAULT_NO_EMPTY_CATCH_OPTIONS,
        ]);
        marker = options.allowMarker;
      },
      CatchClause(node: Node): void {
        const clause = asRecord(node);
        const block = clause['body'];
        if (!isRecord(block) || !Array.isArray(block['body']) || block['body'].length > 0) return;
        const [start, end] = rangeOf(block);
        const comments: BlockComment[] = context.sourceCode
          .getAllComments()
          .map((comment) => ({ value: comment.value, range: comment.range }))
          .filter((comment) => comment.range[0] > start && comment.range[1] < end)
          .map((comment) => ({ value: comment.value, end: comment.range[1] }));
        if (comments.some((comment) => isMarker(comment, marker))) return;
        const edits = rethrowEdits(context.sourceCode.text, clause, comments);
        context.report({
          node,
          messageId: 'emptyCatch',
          ...(edits === undefined
            ? {}
            : {
                suggest: [
                  {
                    messageId: 'rethrow',
                    fix: (fixer: Fixer) =>
                      edits.map((edit) =>
                        fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text),
                      ),
                  },
                ],
              }),
        });
      },
    };
  },
});
