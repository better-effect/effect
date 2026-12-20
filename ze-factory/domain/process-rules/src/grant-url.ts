import type { ItemSnapshot } from '@better-effect/zf-model/internal/documents.ts';
import { fieldsOf, firstLineOf, wordsOf } from '@better-effect/zf-model/internal/marker-fields.ts';

const GRANT_HEAD = 'REVIEW GRANT ';

export function grantLinkOf(
  snapshot: ItemSnapshot,
  input: { readonly stage: string; readonly agentId: string; readonly head: string | undefined },
): string | undefined {
  const found = [...snapshot.issueComments, ...snapshot.pullComments]
    .filter((comment) => firstLineOf(comment.body).startsWith(GRANT_HEAD))
    .filter((comment) => {
      const fields = fieldsOf(wordsOf(firstLineOf(comment.body)));
      const head = fields.get('head');
      return (
        fields.get('stage') === input.stage &&
        fields.get('reviewer') === input.agentId &&
        (input.stage === 'plan-review' || head === input.head)
      );
    })
    .toSorted((a, b) => {
      const gap = Date.parse(a.createdAt) - Date.parse(b.createdAt);
      return gap === 0 ? a.id - b.id : gap;
    });
  return found.at(-1)?.url;
}
