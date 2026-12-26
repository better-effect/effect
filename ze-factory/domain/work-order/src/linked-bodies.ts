import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorText } from '@better-effect/zf-model';
import { readTwice } from './read-twice.ts';
import type { ItemSnapshot } from '@better-effect/zf-model';
import { watchedOf } from '@better-effect/zf-ports';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import type { MarkerText } from '@better-effect/zf-process-rules';
import { linkedRefsOf } from './linked-issues.ts';
import type { LinkedRef } from './linked-issues.ts';

export const LINKED_BODY_LIMIT = 3;
export const LINKED_BODY_FOLDER = 'linked-issues';

export interface LinkedBody {
  readonly number: number;
  readonly source: LinkedRef['source'];
  readonly text: string;
  readonly read: boolean;
}

const SOURCE_TEXT: readonly (readonly [LinkedRef['source'], string])[] = Object.freeze([
  Object.freeze(['blocker', 'a blocker of the item'] as const),
  Object.freeze(['body', 'named in the issue body'] as const),
  Object.freeze(['comment', 'named in a comment'] as const),
]);

export function linkedBodyWhat(body: LinkedBody): string {
  const source = SOURCE_TEXT.find(([key]) => key === body.source)?.[1] ?? body.source;
  return body.read
    ? `The title, state, labels and body of #${String(body.number)}, ${source}.`
    : `Not read: #${String(body.number)}, ${source}. The file holds the error. Ask with a request \`issue\` when you need it.`;
}

function bodyOf(tracker: IssueTrackerPort, ref: LinkedRef): Op<LinkedBody> {
  return op('read-linked-body')(async (ctx) => {
    const issue = await ctx.use(readTwice(watchedOf(tracker).issue(ref.number)));
    if (!issue.ok) return { ...ref, read: false, text: `not read: ${errorText(issue.error)}\n` };
    const { title, url, state, labels, body } = issue.value;
    return {
      ...ref,
      read: true,
      text: `# #${String(ref.number)} ${title}\n${url}\nState: ${state}. Labels: ${labels.join(', ')}.\n\n${body}\n`,
    };
  });
}

export function linkedBodies(
  tracker: IssueTrackerPort,
  texts: readonly MarkerText[],
  snapshot: ItemSnapshot,
): Op<readonly LinkedBody[]> {
  return op('linked-bodies')(async (ctx) => {
    const refs = linkedRefsOf(snapshot, texts).slice(0, LINKED_BODY_LIMIT);
    return ctx.use(
      all(
        refs.map((ref) => bodyOf(tracker, ref)),
        { concurrency: LINKED_BODY_LIMIT },
      ),
    );
  });
}
